!macro customUnInstall
  # Upgrades run the old uninstaller with --updated: keep the plugin then.
  ${ifNot} ${isUpdated}
    RMDir /r "$PROFILE\.gemini\config\plugins\fofoca"
  ${endIf}
!macroend
