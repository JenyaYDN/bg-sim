@echo off
rem Build native\bgsim.wasm — the C++ engine as WebAssembly, run by node.exe (src\native\wasm.js).
rem Used on Windows: Smart App Control blocks unsigned .exe files, but not a .wasm loaded by the signed node.exe.
rem Compiler: Zig (pip install ziglang), which bundles clang + libc++ + wasi-libc.
setlocal
cd /d "%~dp0.."
set ZIG=zig
where zig >nul 2>nul || set ZIG=python -m ziglang
%ZIG% c++ -target wasm32-wasi -O3 -std=c++20 -DBGSIM_WASM -fno-exceptions -mexec-model=reactor -msimd128 -mbulk-memory ^
  -o bgsim.tmp.wasm bgsim.cpp || exit /b 1
move /y bgsim.tmp.wasm bgsim.wasm >nul || exit /b 1
echo built native\bgsim.wasm
