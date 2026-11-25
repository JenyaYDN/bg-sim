@echo off
rem Windows launcher: starts BG Sim in the background (no console window). If it is already running, shows the control window.
start "" /min powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0run.ps1" -Hidden
