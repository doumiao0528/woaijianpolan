window.addEventListener('error',e=>{if(document.title!=='VaalReady')document.title='VaalFail:'+(e.message||e.target?.src||'離線檔案讀取失敗')},true)
window.addEventListener('unhandledrejection',e=>{if(document.title!=='VaalReady')document.title='VaalFail:'+String(e.reason)})
