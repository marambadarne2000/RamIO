// Deployment settings only. Website URLs cannot change the executable or sandbox.
export function browserOptions() {
  const channel=process.env.RAMIO_BROWSER_CHANNEL || (process.platform==='win32'?'msedge':undefined)
  return { ...(channel?{channel}:{}), headless:true, chromiumSandbox:process.env.RAMIO_BROWSER_SANDBOX==='true' }
}
