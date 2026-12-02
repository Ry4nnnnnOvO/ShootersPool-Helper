// build.js — compile the self-contained combined.c -> spcomb.dll
// combined.c already has both payload byte arrays inlined (via sp_payloads.h),
// so no original DLLs and no re-patching are needed. Only a C compiler (TCC).
//
// Usage: node build.js
// Requires: TCC (set TCC env var to tcc.exe, or have tcc on PATH)
const path = require('path');
const { execFileSync } = require('child_process');

const DIR = __dirname;
const TCC = process.env.TCC || 'tcc';
const OUT = path.join(DIR, 'spcomb.dll');

execFileSync(TCC, ['-shared', '-DSP_LOAD_ORDER=1', '-o', OUT, path.join(DIR, 'combined.c')], { stdio: 'inherit' });
console.log('built', OUT);
