const { existsSync } = require('node:fs')
const { join } = require('node:path')
const { execFileSync } = require('node:child_process')

if (process.platform === 'win32' && process.env.LOCALAPPDATA && existsSync('.env.local')) {
  process.loadEnvFile('.env.local')
  const root = join(process.env.LOCALAPPDATA, 'MediLoop')
  const data = join(root, 'pg17')
  const ctl = join(root, 'node_modules', '@embedded-postgres', 'windows-x64', 'native', 'bin', 'pg_ctl.exe')
  const url = new URL(process.env.DATABASE_URL || 'file:///')
  if (url.hostname === 'localhost' && (url.port || '5432') === '5432' &&
      url.pathname === '/mediloop' && existsSync(ctl) && existsSync(join(data, 'PG_VERSION'))) {
    const socket = require('node:net').connect(5432, 'localhost')
    socket.once('connect', () => socket.destroy())
    socket.once('error', error => {
      if (error.code !== 'ECONNREFUSED') throw error
      execFileSync(ctl, ['start', '-D', data, '-l', join(data, 'server.log')], {stdio:'inherit', windowsHide:true})
    })
  }
}
