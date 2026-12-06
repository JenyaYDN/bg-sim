@echo off
rem Build native\bgsim.exe on Windows. Uses MSVC (cl.exe) if it is on PATH or Visual Studio Build Tools are installed,
rem otherwise MinGW-w64 g++. Builds to a temp file and renames (the running daemon may start bgsim at any moment).
setlocal
cd /d "%~dp0.."

where cl >nul 2>nul && goto msvc
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if exist "%VSWHERE%" (
  for /f "usebackq delims=" %%i in (`"%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSDIR=%%i"
)
if defined VSDIR if exist "%VSDIR%\VC\Auxiliary\Build\vcvars64.bat" (
  call "%VSDIR%\VC\Auxiliary\Build\vcvars64.bat" >nul
  goto msvc
)
where g++ >nul 2>nul && goto mingw
echo ERROR: no C++ compiler found (install Visual Studio Build Tools "Desktop development with C++" or MinGW-w64)
exit /b 1

:msvc
rem /arch:AVX2 is fine for the dev machine; "build.cmd portable" makes a build for any x86-64 CPU
set ARCH=/arch:AVX2
if /i "%1"=="portable" set ARCH=
cl /nologo /O2 /Oi /GL /std:c++20 /EHsc /MT %ARCH% /D_CRT_SECURE_NO_WARNINGS bgsim.cpp /Fe:bgsim.tmp.exe /Fo:bgsim.obj /link /LTCG || exit /b 1
del /q bgsim.obj 2>nul
move /y bgsim.tmp.exe bgsim.exe >nul || exit /b 1
echo built native\bgsim.exe (MSVC)
exit /b 0

:mingw
set ARCH=-march=native
if /i "%1"=="portable" set ARCH=-march=x86-64-v2 -mtune=generic
g++ -O3 %ARCH% -std=c++20 -pthread -static -s -o bgsim.tmp.exe bgsim.cpp || exit /b 1
move /y bgsim.tmp.exe bgsim.exe >nul || exit /b 1
echo built native\bgsim.exe (MinGW)
exit /b 0
