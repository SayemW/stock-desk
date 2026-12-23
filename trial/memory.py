import json, sys
import psutil

def tree(pid):
    process = psutil.Process(int(pid))
    return {p.pid for p in [process, *process.children(recursive=True)]}

def rss(pids):
    total = 0
    for pid in pids:
        try:
            total += psutil.Process(pid).memory_info().rss
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            pass
    return total

shell, server = map(tree, sys.argv[1:3])
print(json.dumps(dict(shellRSS=rss(shell), serverRSS=rss(server), shellProcesses=len(shell))))
