import {calculate} from './guard.js'
self.onmessage=({data})=>{try{postMessage({result:calculate(data.s,data.o)})}catch(e){postMessage({error:e.message||'計算失敗，請核對盤面。'})}}
