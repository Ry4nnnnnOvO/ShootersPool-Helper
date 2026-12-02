// build.js — one-step build: patch original DLLs -> sp_payloads.h -> compile -> spcomb.dll
//
// If the two original DLLs are present (see SRC_CHEAT / SRC_SNOOKER below), their
// patched byte arrays are regenerated into sp_payloads.h. If they are missing
// (e.g. a fresh clone where only the pre-generated sp_payloads.h exists), that
// step is skipped and compilation uses the existing sp_payloads.h.
//
// Usage: node build.js
// Requires: TCC (set TCC env var to tcc.exe, or have tcc on PATH)
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DIR = __dirname;
const TCC = process.env.TCC || 'tcc';
const OUT = path.join(DIR, 'spcomb.dll');
const PAYLOADS_H = path.join(DIR, 'sp_payloads.h');

// Original DLL locations (optional — only needed to regenerate payloads)
const SRC_CHEAT = 'D:/Downloads/shooters_cheat_[unknowncheats.me]_.dll';
const SRC_SNOOKER = 'D:/Downloads/snooker_trajectory_overlay_v20_[unknowncheats.me]_.dll';

// ---------- patch shooters_cheat ----------
function patchCheat(srcPath) {
  const buf = fs.readFileSync(srcPath);
  const TEXT_RAW = 0x400, TEXT_VA = 0x1000, DATA_RAW = 0x98400, DATA_VA = 0x99000;
  // Skip DrawAimLine + TrackingCross hook creation, BUT keep 0x82ed..0x82fe
  // (GetModuleHandle base + `push edi`). Jumping from 0x82ed would skip the
  // matched `pop edi` at 0x83d0/0x83e8 and corrupt the stack -> crash.
  // So patch at 0x82ff (lea edi,[eax+0x160970], 7 bytes) -> jmp 0x837b.
  const site = 0x82ff - TEXT_VA + TEXT_RAW;
  buf[site] = 0xE9; buf[site + 1] = 0x77; buf[site + 2] = 0x00;
  buf[site + 3] = 0x00; buf[site + 4] = 0x00;
  buf[site + 5] = 0x90; buf[site + 6] = 0x90;
  // ForceAimLines=0, ForceTracking=0 (game must not draw its own lines)
  const at = (rva) => DATA_RAW + (rva - DATA_VA);
  buf[at(0x99930)] = 0;
  buf[at(0x99931)] = 0;
  return buf;
}

// ---------- patch snooker overlay ----------
function patchSnooker(srcPath) {
  const buf = fs.readFileSync(srcPath);
  const fileOff = (rva) => rva - 0x1000 + 0x400;
  // debug log path -> generic temp
  {
    const off = 0x38600 + (0x3a308 - 0x3a000);
    let end = off;
    while (end + 1 < buf.length && !(buf[end] === 0 && buf[end + 1] === 0)) end += 2;
    const rep = Buffer.from('C:\\Windows\\Temp\\sp_snooker.log\0', 'utf16le');
    if (rep.length <= end + 2 - off) { rep.copy(buf, off); buf.fill(0, off + rep.length, end + 2); }
  }
  const NOP6 = [0x90, 0x90, 0x90, 0x90, 0x90, 0x90];
  const six = [0x8165,0x817b,0x1acc9,0x1167e,0x1168f,0x10b9d,0x10baa,0x6be1,0x6bed,0x6bff,0x6bc9,0x15606,0x1560f,0x1561d,0x1573a,0x15746,0x15760,0x15770,0x155db,0x155f8,0x156a4,0x156e0,0x1571e,0x1572c];
  for (const rva of six) { const o = fileOff(rva); NOP6.forEach((v, i) => { buf[o + i] = v; }); }
  const two = [0x6cc6,0x6cce,0x6cd4,0x6d28,0x15780,0x1578c,0x15798,0x157a7,0x157b6,0x157c1,0x157c9,0x157e0,0x157e4];
  for (const rva of two) { const o = fileOff(rva); buf[o] = 0x90; buf[o + 1] = 0x90; }
  return buf;
}

function arr(name, b) {
  const parts = [];
  for (let i = 0; i < b.length; i += 24) parts.push(Array.from(b.slice(i, i + 24)).join(','));
  return `const unsigned int ${name}_len = ${b.length};\nconst unsigned char ${name}_data[${b.length}] = {\n${parts.join(',\n')}\n};\n`;
}

// ---------- 1) regenerate sp_payloads.h if originals are present ----------
if (fs.existsSync(SRC_CHEAT) && fs.existsSync(SRC_SNOOKER)) {
  const cheat = patchCheat(SRC_CHEAT);
  const snooker = patchSnooker(SRC_SNOOKER);
  fs.writeFileSync(PAYLOADS_H,
    '#ifndef SP_PAYLOADS_H\n#define SP_PAYLOADS_H\n\n' +
    arr('g_dll_cheat', cheat) + '\n' + arr('g_dll_snooker', snooker) + '\n#endif\n');
  console.log('regenerated sp_payloads.h from original DLLs');
} else {
  console.log('original DLLs not found, using existing sp_payloads.h');
}

// ---------- 2) compile ----------
execFileSync(TCC, ['-shared', '-DSP_LOAD_ORDER=1', '-o', OUT, path.join(DIR, 'combined.c')], { stdio: 'inherit' });
console.log('built', OUT);
