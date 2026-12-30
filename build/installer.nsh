; Tambahan installer NSIS (dipakai electron-builder lewat nsis.include).
; Berjalan sebagai administrator karena perMachine: true.

!define FW_PG "G-AntreEasy - PostgreSQL"
!define FW_UPDATE "G-AntreEasy - Server pembaruan"

!macro customInstall
  SetRegView 64

  ; 1. Microsoft Visual C++ Redistributable x64 — dibutuhkan postgres.exe.
  ReadRegDWORD $0 HKLM "SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64" "Installed"
  ${If} $0 != 1
    ${If} ${FileExists} "$INSTDIR\resources\vcredist\vc_redist.x64.exe"
      DetailPrint "Memasang Microsoft Visual C++ Redistributable (x64)..."
      ExecWait '"$INSTDIR\resources\vcredist\vc_redist.x64.exe" /install /quiet /norestart' $1
      DetailPrint "Visual C++ Redistributable selesai (kode $1)."
    ${Else}
      MessageBox MB_OK|MB_ICONEXCLAMATION "Microsoft Visual C++ Redistributable (x64) belum terpasang di PC ini.$\r$\n$\r$\nPC yang menjadi SERVER database membutuhkannya. Unduh 'vc_redist.x64.exe' dari situs Microsoft lalu pasang sebelum menyalakan server." /SD IDOK
    ${EndIf}
  ${EndIf}

  ; 2. Aturan firewall (hanya jaringan Private) agar PC Kasir / CS bisa terhubung ke server.
  ; Hapus aturan bernama lama (sebelum ganti nama aplikasi).
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Antrian CU - PostgreSQL"'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Antrian CU - Server pembaruan"'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="${FW_PG}"'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="${FW_PG}" dir=in action=allow program="$INSTDIR\resources\pgsql\bin\postgres.exe" protocol=TCP profile=private enable=yes'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="${FW_UPDATE}"'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="${FW_UPDATE}" dir=in action=allow program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" protocol=TCP localport=8080 profile=private enable=yes'
  Pop $0
!macroend

!macro customUnInstall
  SetRegView 64
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="${FW_PG}"'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="${FW_UPDATE}"'
  Pop $0
!macroend
