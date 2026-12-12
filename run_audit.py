from pathlib import Path
import subprocess, concurrent.futures,json,sys
root=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path.cwd();files=sorted(root.glob('test*.js'))+sorted(root.glob('test*.mjs'))+sorted((root/'room-worker').glob('test*.mjs'))+sorted(root.glob('test-release*.py'))+list(root.glob('test-chains*.py'))+list(root.glob('test-dependencies*.py'))
def run(p):
 try:
  r=subprocess.run(['python' if p.suffix=='.py' else 'node',str(p)],capture_output=True,text=True,timeout=25,cwd=p.parent);return {'file':str(p.relative_to(root)),'code':r.returncode,'output':(r.stdout+r.stderr)[-2000:]}
 except Exception as e:return {'file':str(p.relative_to(root)),'code':-1,'output':str(e)}
with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool: results=list(pool.map(run,files))
Path(__file__).with_name('test-results.json').write_text(json.dumps(results,ensure_ascii=False,indent=2));print('total',len(results),'pass',sum(r['code']==0 for r in results));
for r in results:
 if r['code']!=0:print(r['file'],r['output'][-500:])
sys.exit(any(r['code']!=0 for r in results))
