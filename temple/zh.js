export const zh={path:'道路',garrison:'衛兵',commander:'指揮官',armoury:'軍械庫',smithy:'鑄造師',spymaster:'情報師',legion:'軍團營房',synth:'合膚實驗室',transcendent:'超凡營房',surgeon:'血肉外科醫師',golem:'魔像工坊',alchemy:'鍊金實驗室',thaumaturge:'奇術師',corruption:'腐化之室',sacrifice:'獻祭之室',generator:'發電機',vault:'寶藏密庫',sacrificial:'獻祭房間',architect:'建築師之室',access:'皇家通道室',reward:'通貨密庫',gems:'族裔寶石密庫',augments:'增幅物密庫',tablets:'碑牌研究密庫',uniques:'遠古聖物密庫',extraction:'萃取室',Water:'水域',Mountain:'山地',Forest:'森林',Grass:'草原',Swamp:'沼澤',Desert:'沙漠',atziri:'阿茲里',lock:'瓦爾羅特・保房',upgrade:'克特帕托・升階',extra:'建築師額外格',reroll:'普希瓦爾・重骰',rewardMed:'重骰限制房',waystone:'追加換界石詞綴'}
export const medalName=k=>k.startsWith('add:')?'烏爾摩堤聖徽・'+zh[k.slice(4)]:({lock:'瓦爾羅特聖徽・保房',upgrade:'克特帕托聖徽・升階',extra:'艾斯祖太聖徽・額外限制房',reroll:'普希瓦爾聖徽・重骰手牌',reward:'荷霖蔡聖徽・重骰限制房',waystone:'善堤比聖徽・換界石詞綴',add:'烏爾摩堤聖徽・加房'})[k]||'聖徽'
// Names printed on the left-hand cards can differ from the placed rooms.
export const cardLabel=c=>({surgeon:'手術病房',armoury:'倉庫',alchemy:'靈魂密室',generator:'發電機房',path:'路徑 '+dir(c.mask)})[c.id]||label(c)
export const dir=m=>['↗','↘','↙','↖'].filter((_,i)=>m&(1<<i)).join('')
export const label=c=>c?zh[c.id]+(c.id==='path'?' '+dir(c.mask)+(c.converted?'（轉化）':''):c.t>1?' '+['','I','II','III','IV'][c.t]:''):'空格'

// Use the names printed on the reward cards in the Taiwan client.
export const offerName=id=>({gems:'敬畏寶庫 · 族裔寶石密庫',reward:'奇夏拉的密庫',augments:'吉卡尼的密庫',Grass:'改造研究所・草原',Swamp:'改造研究所・沼澤',Water:'改造研究所・水域',Mountain:'改造研究所・山地',Forest:'改造研究所・森林',Desert:'改造研究所・沙漠'})[id]||zh[id]
