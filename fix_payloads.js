// fix_payloads.js — 修正 cheat payload 的栈不平衡 bug，重新生成 sp_payloads.h
// 根因：原 patch 从 0x82ed 直接 jmp 0x837b，跳过了 0x82fe 的 push edi，
// 而 0x83d0/0x83e8 仍然 pop edi -> 栈错位 -> 崩溃。
// 修正：保留 0x82ed..0x82fe（GetModuleHandle + push edi），只从 0x82ff 跳。
const fs = require('fs');
const path = require('path');

const DIR = __dirname;
const SRC_CHEAT = 'D:/Downloads/shooters_cheat_[unknowncheats.me]_.dll';
const SRC_SNOOKER = 'D:/Downloads/snooker_trajectory_overlay_v20_[unknowncheats.me]_.dll';

function patchCheat(srcPath) {
  const buf = fs.readFileSync(srcPath);
  const TEXT_RAW = 0x400, TEXT_VA = 0x1000, DATA_RAW = 0x98400, DATA_VA = 0x99000;
  // 0x82ff: lea edi,[eax+0x160970] (7 bytes) -> jmp 0x837b + 2 nop
  // 保留 0x82ed..0x82fe：GetModuleHandle 基址 + push edi
  const site = 0x82ff - TEXT_VA + TEXT_RAW;
  buf[site] = 0xE9; buf[site + 1] = 0x77; buf[site + 2] = 0x00;
  buf[site + 3] = 0x00; buf[site + 4] = 0x00;
  buf[site + 5] = 0x90; buf[site + 6] = 0x90;
  const at = (rva) => DATA_RAW + (rva - DATA_VA);
  buf[at(0x99930)] = 0;
  buf[at(0x99931)] = 0;
  return buf;
}

function patchSnooker(srcPath) {
  const buf = fs.readFileSync(srcPath);
  const fileOff = (rva) => rva - 0x1000 + 0x400;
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

const cheat = patchCheat(SRC_CHEAT);
const snooker = patchSnooker(SRC_SNOOKER);

// 验证 cheat patch 结果
const TEXT_RAW = 0x400, TEXT_VA = 0x1000;
const site = 0x82ff - TEXT_VA + TEXT_RAW;
console.log('cheat 0x82ff patch:', Array.from(cheat.slice(site, site + 7)).map(x => x.toString(16).padStart(2, '0')).join(' '));
console.log('cheat 0x82ed-0x82fe 原样(应保留):', Array.from(cheat.slice(0x82ed - TEXT_VA + TEXT_RAW, 0x82ed - TEXT_VA + TEXT_RAW + 18)).map(x => x.toString(16).padStart(2, '0')).join(' '));

fs.writeFileSync(path.join(DIR, 'sp_payloads.h'),
  '#ifndef SP_PAYLOADS_H\n#define SP_PAYLOADS_H\n\n' + arr('g_dll_cheat', cheat) + '\n' + arr('g_dll_snooker', snooker) + '\n#endif\n');
console.log('sp_payloads.h 已重新生成:', fs.statSync(path.join(DIR, 'sp_payloads.h')).size, '字节');
