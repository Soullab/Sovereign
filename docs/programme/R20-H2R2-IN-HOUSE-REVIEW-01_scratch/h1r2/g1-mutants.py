import subprocess,shutil,os,sys
S=sys.argv[1]; SRC=S+'/h1r2g1'; F='lib/cabin/r20HybridRelease.ts'
base=open(SRC+'/'+F).read()
muts=[
 ('P1 below-floor not refused at admission','if ((record.sequence as number) < verifier.minimumSequence) {','if (false) {'),
 ('P2 revocation not checked at admission','if ((verifier.revokedConfigurationDigests ?? []).includes(digestCabinR20Head(record))) {\n      fail(','if (false) {\n      fail('),
 ('P3 revocation not checked in currentness','if ((verifier.revokedConfigurationDigests ?? []).includes(digestCabinR20Head(record))) {\n    fail(','if (false) {\n    fail('),
 ('P4 floor not checked in currentness','if (!Number.isSafeInteger(record.sequence) || (record.sequence as number) < verifier.minimumSequence) {','if (false) {'),
 ('P5 fork pin not checked at admission','record.sequence === verifier.minimumSequence &&\n      verifier.acceptedDigestAtMinimum !== undefined &&\n      digestCabinR20Head(record) !== verifier.acceptedDigestAtMinimum','false'),
 ('P6 missing sequence tolerated under verifier','!Number.isSafeInteger(record.sequence) ||\n      (record.sequence as number) < 1','false'),
]
env=dict(os.environ,CABIN_TEST_NODE_MODULES='/Users/soullab/MAIA-SOVEREIGN/node_modules')
for i,(n,old,new) in enumerate(muts):
    d=S+'/g1_mut_%d'%i
    if os.path.exists(d): shutil.rmtree(d)
    shutil.copytree(SRC,d)
    t=open(d+'/'+F).read()
    if t.count(old)!=1: print(n,'PATTERN COUNT',t.count(old)); shutil.rmtree(d); continue
    open(d+'/'+F,'w').write(t.replace(old,new))
    r=subprocess.run(['node','--test','tests/cabin/scratch-g1-sequence-revocation.test.mjs'],cwd=d,capture_output=True,text=True,env=env)
    f=[l for l in r.stdout.splitlines() if l.startswith('# fail')]
    print(n,'| scratch',f,'-> KILLED' if f and f[0]!='# fail 0' else '-> SURVIVED')
    shutil.rmtree(d)
