#!/usr/bin/env python3
"""
Minerva compute kernel (#241).

Long-running Python subprocess that reads exec requests as JSON-line
messages on stdin and writes streamed events back on stdout. One process
per project; per-notebook namespace dicts so cells in the same notebook
share state but cells in different notebooks don't.

Protocol — request:
  {"op": "exec", "cellId": "<uuid>", "notebookPath": "notes/x.md", "code": "..."}
  {"op": "reset", "notebookPath": "notes/x.md"}      # drop one notebook's namespace
  {"op": "reset"}                                     # drop everything
  {"op": "invalidate", "modules": ["helpers", "python.utils"]}  # #529 — pop sys.modules

Protocol — events:
  {"type": "ready"}                                   # once at startup
  {"cellId": ..., "type": "stdout",  "payload": "..."}
  {"cellId": ..., "type": "stderr",  "payload": "..."}
  {"cellId": ..., "type": "result",  "payload": <json-or-repr>}
  {"cellId": ..., "type": "error",   "payload": {"ename","evalue","traceback"}}
  {"cellId": ..., "type": "done",    "executionTimeMs": <int>}
  {"type": "reset-ack"}
  {"type": "invalidated", "popped": ["helpers"]}      # #529 — modules dropped from sys.modules
  {"type": "protocol-error", "message": "..."}        # malformed request
"""

import sys
import json
import io
import os
import time
import ast
import importlib
import traceback

# Make user .py files in the notebase importable (#2555). APPENDED, so the
# stdlib and installed packages always win: a thoughtbase is not trusted, and
# a `socket.py` / `json.py` at its root must not replace a module the kernel
# (or its network guard) imports later. The bundled `minerva` package stays
# ahead of everything at sys.path[0], the script's own directory.
# The interpreter runs with `-E`, so nothing reached sys.path from
# PYTHONPATH and no thoughtbase `sitecustomize.py` ran at startup.
_project_root = os.environ.get('MINERVA_PROJECT_ROOT')
if _project_root and _project_root not in sys.path:
    sys.path.append(_project_root)


_LOCAL_HOSTS = frozenset({'127.0.0.1', '::1', 'localhost', '', '0.0.0.0'})


def _is_local_address(address):
    """True for addresses the network guard always permits (#1413).

    AF_UNIX addresses are a str/bytes path (not a tuple) — always local; this is
    how the kernel's own RPC channel to the main process rides, so it must never
    be blocked. AF_INET/AF_INET6 addresses are a `(host, port, ...)` tuple; we
    permit loopback only.
    """
    if not isinstance(address, tuple) or not address:
        return True
    host = address[0]
    if host in _LOCAL_HOSTS:
        return True
    # 127.0.0.0/8 is entirely loopback.
    return isinstance(host, str) and host.startswith('127.')


def install_network_guard():
    """Block outbound network from user cells unless explicitly allowed (#1413).

    Defense-in-depth, NOT a hard sandbox. A determined cell can still shell out
    (`subprocess`) or re-enter libc via `ctypes`; real capability containment is
    the OS sandbox (#1329). But nearly every *accidental* or LLM-authored
    exfiltration path — `requests`, `urllib`, `http.client`, a raw socket,
    `pandas.read_csv('https://…')` — funnels through `socket.connect`, so
    guarding it there makes "phone home" fail by default. Loopback + AF_UNIX
    stay open so the kernel's RPC channel and localhost dev services keep working.

    Enabled unless MINERVA_ALLOW_NETWORK == '1' (the Settings → Compute toggle).
    """
    if os.environ.get('MINERVA_ALLOW_NETWORK') == '1':
        return
    import socket

    orig_connect = socket.socket.connect
    orig_connect_ex = socket.socket.connect_ex

    def _blocked(address):
        raise OSError(
            'Network access is disabled for Minerva compute cells. Enable it in '
            'Settings → Compute if you trust this code (host: {!r}).'.format(
                address[0] if isinstance(address, tuple) and address else address
            )
        )

    def guarded_connect(self, address):
        if not _is_local_address(address):
            _blocked(address)
        return orig_connect(self, address)

    def guarded_connect_ex(self, address):
        if not _is_local_address(address):
            _blocked(address)
        return orig_connect_ex(self, address)

    socket.socket.connect = guarded_connect
    socket.socket.connect_ex = guarded_connect_ex


install_network_guard()

namespaces = {}


def get_ns(notebook_path):
    if notebook_path not in namespaces:
        # Fresh module-style globals — __name__ matters for `if __name__ == '__main__'`
        # (cells running this idiom should behave like __main__).
        namespaces[notebook_path] = {
            '__name__': '__main__',
            '__builtins__': __builtins__,
        }
    return namespaces[notebook_path]


def emit(event):
    sys.stdout.write(json.dumps(event) + '\n')
    sys.stdout.flush()


def reset_namespaces(notebook_path):
    if notebook_path is None:
        namespaces.clear()
    else:
        namespaces.pop(notebook_path, None)


def invalidate_modules(module_names):
    """Drop each module name (and any submodule under it) from sys.modules
    so the next `import` re-reads from disk (#529).

    The path → module name conversion lives in TypeScript
    (src/main/compute/python-kernel.ts); the kernel just receives a flat
    list of dotted names. Per-notebook namespaces are NOT touched — names
    already bound from `from helpers import X` keep their stale value
    until the binding cell re-runs. That's the documented contract.

    Returns the list of keys actually popped so the caller can surface a
    UI hint ("Reloaded helpers — re-run cells that imported it.").
    """
    popped = []
    for name in module_names:
        if not isinstance(name, str) or not name:
            continue
        # Exact match + any submodule whose dotted prefix matches. We can't
        # mutate sys.modules while iterating, so snapshot keys first.
        prefix = name + '.'
        for key in list(sys.modules.keys()):
            if key == name or key.startswith(prefix):
                sys.modules.pop(key, None)
                popped.append(key)
    if popped:
        # Tell importlib the finder caches (pyc, namespace package paths,
        # zip imports) are stale so the next `import` discovers the
        # rewritten file rather than serving a stale entry.
        importlib.invalidate_caches()
    return popped


def serialize_value(value):
    """Pick the richest MIME representation we can produce for `value`.

    Returns a `{'mime': str, 'data': any}` bundle. The main-process side
    decodes the bundle into a typed CellOutput (#243). The order of
    detection runs richest → fallback, so a pandas DataFrame doesn't
    accidentally fall through to its text repr just because it also
    has a `_repr_html_`.
    """
    bundle = (
        try_dataframe(value)
        or try_matplotlib(value)
        or try_pil_image(value)
        or try_repr_html(value)
        or try_repr_png(value)
        or try_repr_svg(value)
        or try_json_value(value)
    )
    if bundle is not None:
        return bundle
    return {'mime': 'text/plain', 'data': repr(value)}


# ── Detector helpers ──────────────────────────────────────────────────
#
# Each helper returns either a {mime, data} bundle or None. We avoid
# hard-importing the user-side libraries (pandas, matplotlib, PIL) at
# kernel start — only check the type when the library is actually loaded
# in the user's namespace, so kernel boot stays cheap and a project that
# never touches pandas doesn't pay its import cost.


# Cap rows the kernel emits inline. Matches the issue's 1000-row cap;
# the renderer surfaces "Showing 1000 of N" when truncated.
DATAFRAME_MAX_ROWS = 1000

# Cap on the size of any one image bundle (raw bytes). Anything bigger
# falls through to a text/plain marker so we don't stuff a 50MB PNG
# through stdio (#243).
IMAGE_MAX_BYTES = 5 * 1024 * 1024


def try_dataframe(value):
    if 'pandas' not in sys.modules:
        return None
    pd = sys.modules['pandas']
    if not isinstance(value, getattr(pd, 'DataFrame', tuple())):
        return None
    total = int(len(value))
    truncated = total > DATAFRAME_MAX_ROWS
    df = value.head(DATAFRAME_MAX_ROWS) if truncated else value
    columns = [str(c) for c in df.columns]
    rows = []
    for tup in df.itertuples(index=False, name=None):
        rows.append([_cell_value(v) for v in tup])
    return {
        'mime': 'application/vnd.minerva.dataframe+json',
        'data': {
            'columns': columns,
            'rows': rows,
            'totalRows': total,
            'truncated': truncated,
        },
    }


def try_matplotlib(value):
    """Trailing-figure path: a cell whose last expression is a Figure
    (or `plt.gcf()`, or a sequence-of-axes that resolves back to one)
    renders as an inline PNG. The matplotlib backend hook for explicit
    `plt.show()` capture is a separate ticket — this covers the
    common case."""
    if 'matplotlib' not in sys.modules:
        return None
    figure_module = sys.modules.get('matplotlib.figure')
    if figure_module is None:
        return None
    Figure = getattr(figure_module, 'Figure', None)
    if Figure is None:
        return None
    fig = None
    if isinstance(value, Figure):
        fig = value
    elif hasattr(value, 'figure') and isinstance(getattr(value, 'figure', None), Figure):
        # An Axes (or AxesSubplot) — pull the parent figure.
        fig = value.figure
    if fig is None:
        return None
    import io as _io
    import base64 as _b64
    buf = _io.BytesIO()
    try:
        fig.savefig(buf, format='png', bbox_inches='tight')
    except Exception:
        return None
    raw = buf.getvalue()
    if len(raw) > IMAGE_MAX_BYTES:
        return {
            'mime': 'text/plain',
            'data': '[Figure too large to render inline (>{} bytes)]'.format(IMAGE_MAX_BYTES),
        }
    return {'mime': 'image/png', 'data': _b64.b64encode(raw).decode('ascii')}


def try_pil_image(value):
    if 'PIL.Image' not in sys.modules and 'PIL' not in sys.modules:
        return None
    try:
        from PIL import Image as _PILImage
    except Exception:
        return None
    if not isinstance(value, _PILImage.Image):
        return None
    import io as _io
    import base64 as _b64
    buf = _io.BytesIO()
    try:
        # PIL Images often default to RGBA / palette modes; PNG handles
        # all of them. Fixed format keeps the renderer-side mime stable.
        save_kwargs = {}
        fmt = 'PNG'
        value.save(buf, fmt, **save_kwargs)
    except Exception:
        return None
    raw = buf.getvalue()
    if len(raw) > IMAGE_MAX_BYTES:
        return {
            'mime': 'text/plain',
            'data': '[Image too large to render inline (>{} bytes)]'.format(IMAGE_MAX_BYTES),
        }
    return {'mime': 'image/png', 'data': _b64.b64encode(raw).decode('ascii')}


def try_repr_html(value):
    fn = getattr(value, '_repr_html_', None)
    if not callable(fn):
        return None
    try:
        html = fn()
    except Exception:
        return None
    if not isinstance(html, str) or not html.strip():
        return None
    return {'mime': 'text/html', 'data': html}


def try_repr_png(value):
    fn = getattr(value, '_repr_png_', None)
    if not callable(fn):
        return None
    try:
        png = fn()
    except Exception:
        return None
    if not isinstance(png, (bytes, bytearray)):
        return None
    if len(png) > IMAGE_MAX_BYTES:
        return None
    import base64 as _b64
    return {'mime': 'image/png', 'data': _b64.b64encode(bytes(png)).decode('ascii')}


def try_repr_svg(value):
    fn = getattr(value, '_repr_svg_', None)
    if not callable(fn):
        return None
    try:
        svg = fn()
    except Exception:
        return None
    if not isinstance(svg, str) or not svg.strip():
        return None
    return {'mime': 'image/svg+xml', 'data': svg}


def try_json_value(value):
    """JSON-roundtrippable scalars / lists / dicts pass through as a
    JSON bundle. Renderer treats this as a structured value; falls back
    to text/plain repr if not roundtrippable."""
    try:
        json.dumps(value)
    except (TypeError, ValueError):
        return None
    return {'mime': 'application/json', 'data': value}


def _cell_value(v):
    """Coerce a DataFrame cell into a JSON-emittable scalar.

    Pandas hands us numpy scalars (`int64`, `float64`, `Timestamp`, …)
    that don't survive `json.dumps`. We coerce on the way out so the
    renderer doesn't have to know about pandas types.
    """
    if v is None:
        return None
    # Pandas / numpy scalar — `.item()` unwraps to a native Python type.
    item = getattr(v, 'item', None)
    if callable(item):
        try:
            v = item()
        except Exception:
            pass
    if isinstance(v, (str, bool, int, float)) or v is None:
        # Filter out NaN — JSON has no representation; emit null.
        if isinstance(v, float) and v != v:  # NaN check
            return None
        return v
    return str(v)


def set_current_notebook(notebook_path):
    """Tell the bundled `minerva` library which notebook the cell is
    running in (#242). The library reads this for `minerva.ctx()`."""
    try:
        import minerva
        minerva._set_current_notebook(notebook_path)
    except Exception:
        # Library not on path / not importable — ignore; user code will
        # surface a clearer error if they actually try to use it.
        pass


def exec_cell(req):
    cell_id = req.get('cellId')
    code = req.get('code', '')
    notebook = req.get('notebookPath') or '__default__'
    ns = get_ns(notebook)
    set_current_notebook(notebook)

    started = time.monotonic()
    out = io.StringIO()
    err = io.StringIO()
    last_value = None
    has_last_value = False
    error_payload = None

    saved_stdout, saved_stderr = sys.stdout, sys.stderr
    try:
        sys.stdout = out
        sys.stderr = err
        try:
            tree = ast.parse(code, mode='exec')
            # Jupyter-style: if the last statement is a bare expression,
            # exec everything before it then eval the last separately so
            # we can capture its value as `result`.
            if tree.body and isinstance(tree.body[-1], ast.Expr):
                last_expr = tree.body[-1]
                exec_module = ast.Module(body=tree.body[:-1], type_ignores=[])
                exec(compile(exec_module, '<cell>', 'exec'), ns)
                last_value = eval(
                    compile(ast.Expression(body=last_expr.value), '<cell>', 'eval'),
                    ns,
                )
                # `None` is the typical "no value" sentinel for statements
                # like `print(...)` whose return is None — skip in that case
                # to avoid noisy `null` results.
                if last_value is not None:
                    has_last_value = True
            else:
                exec(compile(tree, '<cell>', 'exec'), ns)
        except SystemExit:
            # exit() / sys.exit() — surface as an error rather than killing
            # the whole kernel.
            error_payload = {
                'ename': 'SystemExit',
                'evalue': 'Cell called sys.exit()',
                'traceback': traceback.format_exc().splitlines(),
            }
        except KeyboardInterrupt:
            # Cell was interrupted via "Compute: Interrupt Cell" (#372)
            # — SIGINT on POSIX, an interrupt op on stdin on Windows.
            # Surface as a structured error so any partial stdout
            # captured up to the interrupt still rides through to the
            # renderer below.
            error_payload = {
                'ename': 'KeyboardInterrupt',
                'evalue': 'Cell interrupted',
                'traceback': traceback.format_exc().splitlines(),
            }
        except BaseException as e:
            error_payload = {
                'ename': type(e).__name__,
                'evalue': str(e),
                'traceback': traceback.format_exc().splitlines(),
            }
    finally:
        sys.stdout = saved_stdout
        sys.stderr = saved_stderr

    if out.getvalue():
        emit({'cellId': cell_id, 'type': 'stdout', 'payload': out.getvalue()})
    if err.getvalue():
        emit({'cellId': cell_id, 'type': 'stderr', 'payload': err.getvalue()})
    if error_payload:
        emit({'cellId': cell_id, 'type': 'error', 'payload': error_payload})
    elif has_last_value:
        emit({'cellId': cell_id, 'type': 'result', 'payload': serialize_value(last_value)})

    elapsed_ms = int((time.monotonic() - started) * 1000)
    emit({'cellId': cell_id, 'type': 'done', 'executionTimeMs': elapsed_ms})


# Interrupting a running cell on Windows (#2189). POSIX main sends SIGINT,
# which Python raises in the main thread as KeyboardInterrupt. Windows has no
# signal Node can deliver (its process.kill terminates, whatever the signal),
# so main writes {"op": "interrupt"} to stdin instead, and on Windows a reader
# thread reads the protocol pipe: an interrupt raises SIGINT in-process
# (signal.raise_signal runs the C handler, which is what also wakes a
# blocking time.sleep — _thread.interrupt_main sets the flag but not that
# event), and every other line goes on a queue the main loop reads exactly as
# it read stdin. POSIX keeps the plain readline — except under bubblewrap
# (#2186), where the spawned pid is bwrap, the interpreter's parent, and a
# SIGINT there ends the sandbox instead of the cell: main then sets
# MINERVA_STDIN_INTERRUPT=1 and the same reader thread takes the op.
#
# The thread reads a PRIVATE duplicate of the pipe, and fd 0 / sys.stdin are
# pointed at NUL: on Windows, a synchronous read pending on a pipe handle
# blocks other calls on it, and the buffered sys.stdin holds its lock for the
# whole readline — `import pandas` hung behind it. Cell code calling input()
# now reads EOF, rather than the protocol stream.
_THREADED_STDIN = os.name == 'nt' or os.environ.get('MINERVA_STDIN_INTERRUPT') == '1'
_executing = False


def _start_stdin_reader():
    import queue
    import signal
    import threading

    protocol = open(os.dup(0), 'r', encoding='utf-8', newline='\n')
    null_fd = os.open(os.devnull, os.O_RDONLY)
    os.dup2(null_fd, 0)
    os.close(null_fd)
    sys.stdin = open(os.devnull, 'r')
    lines = queue.Queue()

    def pump():
        for raw in iter(protocol.readline, ''):
            try:
                is_interrupt = json.loads(raw).get('op') == 'interrupt'
            except (ValueError, AttributeError):
                is_interrupt = False  # the main loop reports it
            if is_interrupt:
                if _executing:
                    # Windows: raise_signal runs the C handler, which sets the
                    # event a blocking time.sleep waits on. POSIX (bubblewrap,
                    # #2186): raise() delivers to THIS thread, so the main
                    # thread's sleep would run to the end before it saw the
                    # flag — send the signal to the main thread instead,
                    # whose syscall returns EINTR and raises KeyboardInterrupt.
                    if os.name == 'nt':
                        signal.raise_signal(signal.SIGINT)
                    else:
                        signal.pthread_kill(threading.main_thread().ident, signal.SIGINT)
                continue
            lines.put(raw)
        lines.put('')  # EOF

    threading.Thread(target=pump, name='minerva-stdin', daemon=True).start()
    return lines.get


def main():
    emit({'type': 'ready'})
    next_line = _start_stdin_reader() if _THREADED_STDIN else sys.stdin.readline
    while True:
        try:
            _serve(next_line)
            return
        except KeyboardInterrupt:
            # An interrupt that lands just after a cell finished (racing the
            # cell's end) arrives here, between cells; exec_cell handles one
            # that lands during a cell. Keep serving rather than lose every
            # notebook's namespace (#372, #2189).
            continue


def _serve(next_line):
    global _executing
    while True:
        try:
            line = next_line()
        except KeyboardInterrupt:
            # SIGINT delivered between cells — i.e. the user mashed
            # Interrupt Cell after the previous cell already finished
            # but before the next request arrives. Swallow and keep
            # serving; killing the kernel here would lose every
            # notebook's namespace, exactly the failure mode the
            # interrupt was supposed to avoid (#372).
            continue
        if not line:
            # EOF — parent process closed stdin.
            break
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except json.JSONDecodeError as e:
            emit({'type': 'protocol-error', 'message': f'JSON parse: {e}'})
            continue
        op = req.get('op', 'exec')
        if op == 'exec':
            try:
                _executing = True
                try:
                    exec_cell(req)
                finally:
                    _executing = False
            except Exception as e:
                # exec_cell catches everything inside the user code path;
                # this is a kernel-side bug if reached.
                emit({
                    'cellId': req.get('cellId'),
                    'type': 'error',
                    'payload': {
                        'ename': 'KernelError',
                        'evalue': str(e),
                        'traceback': traceback.format_exc().splitlines(),
                    },
                })
                emit({'cellId': req.get('cellId'), 'type': 'done', 'executionTimeMs': 0})
        elif op == 'reset':
            reset_namespaces(req.get('notebookPath'))
            emit({'type': 'reset-ack'})
        elif op == 'invalidate':
            # #529 — fire-and-forget; we still emit a confirmation event
            # so tests can observe the pop list and the renderer can show
            # a subtle toast. An empty popped list (the module was never
            # imported) is a no-op silently.
            mods = req.get('modules') or []
            popped = invalidate_modules(mods)
            emit({'type': 'invalidated', 'popped': popped})
        elif op == 'interrupt':
            # Between cells there's nothing to interrupt. On Windows the stdin
            # reader thread consumes these before they get here (#2189).
            pass
        else:
            emit({'type': 'protocol-error', 'message': f'Unknown op: {op}'})


if __name__ == '__main__':
    main()
