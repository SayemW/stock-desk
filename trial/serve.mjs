import '../test/own-data.ts';
import {openDesk, STOCKS} from '../test/page/desk.ts';
const extra = Array.from({length:51-STOCKS.length}, (_,i)=>({
  symbol:'TST'+String.fromCharCode(65+Math.floor(i/26),65+i%26), name:'Trial', exchange:'NYSE'
}));
const desk = await openDesk(extra);
console.log(desk.site+'#'+STOCKS[0].symbol);
process.stdin.resume();
process.stdin.on('end', () => {desk.close();process.exit(0)});
