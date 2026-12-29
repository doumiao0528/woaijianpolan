const { contextBridge, ipcRenderer: r } = require('electron');
const ON = ['note', 'item', 'collapsed', 'hot', 'keys', 'newver', 'offwait', 'tabnote', 'tabheat'], CALL = ['init', 'league', 'query', 'clip', 'copy', 'open', 'verify', 'collapse', 'quit', 'ratio', 'currency', 'drag', 'div', 'shortcut', 'marks', 'offers', 'offstop', 'rerank', 'stop', 'opt', 'bar', 'update', 'tabs', 'tabget', 'tabcombo', 'tabparse', 'heatnow'];
contextBridge.exposeInMainWorld('api', { on: (c, f) => ON.includes(c) && r.on(c, (_, d) => f(d)), ...Object.fromEntries(CALL.map(c => [c, (...a) => r.invoke(c, ...a)])) });
