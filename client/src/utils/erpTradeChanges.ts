import type {CorrectionRow,TradeComparison} from '../services/erpLedgerService';

export function groupDecimal(raw:string){
  return raw.replace(/^-?\d+/,digits=>digits.replace(/\B(?=(\d{3})+(?!\d))/g,','));
}

const format=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:4});
export function tradeChanges(data:TradeComparison,rows:CorrectionRow[]){
  const currency=data.currency==='KRW'?'원':' '+data.currency;
  const changes:{labels:string[];before:string;after:string;delta:string;direction:number}[]=[];
  function add(label:string,before:number,after:number,unit:string,scale=1){
    if(before===after)return;
    const show=(n:number)=>format.format(n/scale)+unit;
    const a=show(before),b=show(after);
    const same=changes.find(change=>change.before===a&&change.after===b);
    if(same){same.labels.push(label);return;}
    changes.push({labels:[label],before:a,after:b,delta:(after>before?'+':'−')+show(Math.abs(after-before)),direction:Math.sign(after-before)});
  }
  if(data.outstanding)add('연결 거래 미반환 수량',...data.outstanding,' '+data.unit,10000);
  if(data.repayment)add('입고로 반환한 차용 수량',...data.repayment,' '+data.unit,10000);
  add('거래 수량',...data.quantity,' '+data.unit,10000);
  add('단가',...data.price,currency,10000);
  add('공급가액',...data.net,currency,data.scale);
  add('부가세',...data.tax,currency,data.scale);
  add(data.sale?'매출 합계':'매입 합계',...data.gross,currency,data.scale);
  const stocks=new Map<string,CorrectionRow>();
  for(const row of rows){
    const key=JSON.stringify([row.itemId||row.code,row.warehouseId||row.warehouseName]);
    const first=stocks.get(key)||row;
    stocks.set(key,{...first,afterQuantity:row.afterQuantity,afterValue:row.afterValue});
  }
  for(const row of stocks.values()){
    const prefix=stocks.size>1?row.name+' · '+row.warehouseName+' ':'';
    add(prefix+'재고 수량',row.beforeQuantity,row.afterQuantity,' '+row.unit);
    add(prefix+'재고금액',row.beforeValue,row.afterValue,'원');
  }
  if(data.balance){
    const [before,after]=data.balance;
    add(data.sale?'거래처 미수금':'거래처 미지급금',Math.max(0,before),Math.max(0,after),currency,data.scale);
    add(data.sale?'거래처 반환 예정액':'환급받을 금액',Math.max(0,-before),Math.max(0,-after),currency,data.scale);
  }
  return changes;
}
