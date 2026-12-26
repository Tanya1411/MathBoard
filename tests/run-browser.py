"""Run browser tests side by side: most of their time is waiting, and a private repository pays for every minute.

python tests/run-browser.py [-j N] tests/browser-tools.py tests/browser-poll.py ...
Every test gets its own port and browser. All tests run even when one fails; the failed ones are named at the end.
"""
import argparse
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed


def run(test):
    start = time.monotonic()
    done = subprocess.run([sys.executable, test], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    return test, done.returncode, time.monotonic() - start, done.stdout.decode("utf-8", "replace")


parser = argparse.ArgumentParser()
parser.add_argument("-j", "--jobs", type=int, default=3)
parser.add_argument("tests", nargs="+")
args = parser.parse_args()
failed = []
with ThreadPoolExecutor(args.jobs) as pool:
    for job in as_completed([pool.submit(run, test) for test in args.tests]):
        test, code, seconds, output = job.result()
        print(f"::group::{'PASS' if code == 0 else 'FAIL'} {test} ({seconds:.0f} s)\n{output}\n::endgroup::", flush=True)
        if code:
            failed.append(test)
for test in failed:
    print(f"::error::Failed: {test}")
sys.exit(bool(failed))
