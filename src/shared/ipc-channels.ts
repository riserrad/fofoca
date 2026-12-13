export const IPC_CHANNELS = {
  PTY_SPAWN: 'pty:spawn',
  PTY_WRITE: 'pty:write',
  PTY_RESIZE: 'pty:resize',
  PTY_KILL: 'pty:kill',
  PTY_GET_BUFFER: 'pty:get-buffer',
  PTY_DATA: 'pty:data',
  PTY_STATUS: 'pty:status',
  PTY_EXIT: 'pty:exit',
  SYSTEM_CAPABILITIES: 'system:capabilities',
  SYSTEM_PICK_FOLDER: 'system:pick-folder',
  SYSTEM_OPEN_FOLDER: 'system:open-folder',
  SYSTEM_OPEN_EXTERNAL: 'system:open-external',
  HARNESS_PREVIEW: 'harness:preview',
  WORKSPACE_LOAD: 'workspace:load',
  WORKSPACE_SAVE: 'workspace:save'
} as const
