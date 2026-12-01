import subprocess,shutil,os,sys
S=sys.argv[1]; SRC=S+'/h1r2ckout'
muts=[
 ('M2 nonce-replay check disabled','lib/cabin/r20ExternalCurrentness.ts','attestation.challengeNonce !== request.challengeNonce','false && attestation.challengeNonce !== request.challengeNonce'),
 ('M3 completion allowed with activeObligations','lib/cabin/r20HybridRelease.ts','head.record.activeObligations !== 0 ||','false ||'),
 ('M4 completion currentness expiry disabled','lib/cabin/r20HybridRelease.ts',"if (Date.parse(admission.expiresAt) <= now.getTime()) {\n    fail(CABIN_R20_FEDERATED_COMPLETION_EXPIRED);","if (false && Date.parse(admission.expiresAt) <= now.getTime()) {\n    fail(CABIN_R20_FEDERATED_COMPLETION_EXPIRED);"),
 ('M5 PIN not bound to HEAD envelope','lib/cabin/r20HybridRelease.ts','pin.record.headEnvelopeSha256 !== headEnvelopeSha256 ||','false ||'),
 ('M6 provider retention horizon unchecked','lib/cabin/r20HybridRelease.ts','retainUntil < requiredRetention ||','false ||'),
 ('M7 head not bound to local attestation','lib/cabin/r20HybridRelease.ts','head.record.localAttestationSha256 !== localAttestationSha256','false'),
]
env=dict(os.environ,CABIN_TEST_NODE_MODULES='/Users/soullab/MAIA-SOVEREIGN/node_modules')
for i,(name,f,old,new) in enumerate(muts):
    d=S+'/g8_mut_%d'%i
    if os.path.exists(d): shutil.rmtree(d)
    shutil.copytree(SRC,d)
    t=open(d+'/'+f).read()
    if t.count(old)!=1: print(name,'-> PATTERN COUNT',t.count(old)); continue
    open(d+'/'+f,'w').write(t.replace(old,new))
    st=subprocess.run(['python3','-I','tests/cabin/r20-h1r2-static-contract.py'],cwd=d,capture_output=True,text=True)
    tr=subprocess.run(['node','--test','tests/cabin/r20-local-federated-h1r2.test.mjs','tests/cabin/maia-longitudinal-s2.test.mjs'],cwd=d,capture_output=True,text=True,env=env)
    sc=subprocess.run(['node','--test','tests/cabin/scratch-h1r2-g5-g9.test.mjs'],cwd=d,capture_output=True,text=True,env=env)
    spf=[l for l in sc.stdout.splitlines() if l.startswith('# fail')]
    pf=[l for l in tr.stdout.splitlines() if l.startswith('# pass') or l.startswith('# fail')]
    print(name,'| static rc=%d'%st.returncode,'| packet behavioural',pf,'| scratch',spf)
    shutil.rmtree(d)
