const labels:Record<string,string>={itemId:'구성 품목',code:'코드',name:'이름',purchasePrice:'매입단가',salePrice:'판매단가',active:'사용 상태',quantity:'수량',value:'장부금액',beforeQuantity:'변경 전 수량',afterQuantity:'변경 후 수량',beforeValue:'변경 전 금액',afterValue:'변경 후 금액',warehouseName:'창고',direction:'입출고 유형',reason:'사유',date:'거래일',sourceDocumentNo:'원문서',notes:'비고',unit:'단위',specification:'규격',components:'조합 구성',status:'상태',revision:'버전'};
type Fields=Record<string,unknown>;
type Pair={path?:string;before:Fields|null;after:Fields|null};
const fmt=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:6});
const ignored=/^(?:id|companyId|revision|version|order|rowNo|fingerprint|hash|normalized.*|.*Key|.*At|.*By|.*Id|.*Ids|search.*|pdf|sealData|signatureData|effect|tokens|updated|created)$/i;
Object.assign(labels,{amount:'금액',price:'단가',supply:'공급가액',tax:'세액',total:'합계',cost:'원가',currency:'통화',partnerName:'거래처',documentNo:'거래번호',taxType:'과세 구분',address:'주소',contactName:'담당자',phone:'연락처',email:'이메일',registrationNumber:'사업자등록번호',country:'국가',group:'분류',quantityScaled:'수량',priceScaled:'단가',amountMinor:'금액',paidMinor:'지급액',openingMinor:'기초 잔액',taxRateScaled:'세율',exchangeRateScaled:'환율',itemType:'품목 유형',type:'유형',method:'방법',reference:'참조',priceBasis:'단가 기준'});
export function auditChanges(entries:Pair[]){
  const result:{label:string;before:string;after:string;delta:string}[]=[];
  // Older movements record the change but may lack the preceding trade balance.
  const effects=new Map<string,{amount:number;unit:string}>();
  function effect(label:string,n:unknown,unit:string,sign=1){
    if(typeof n!=='number'||!Number.isFinite(n))return;
    effects.set(label,{amount:(effects.get(label)?.amount||0)+sign*n,unit});
  }
  const stocks=new Map<string,{title:string;first:Fields;last:Fields}>();
  const add=(label:string,a:unknown,b:unknown,key:string,currency:string)=>{
    if(Object.is(a??null,b??null))return;
    const scale=key.endsWith('Minor')?(['KRW','JPY'].includes(currency)?1:100):/^(taxRate|exchangeRate)Scaled$/.test(key)?1000000:key.endsWith('Scaled')?10000:1;
    const won=['purchasePrice','salePrice','value','cost'].includes(key);
    const unit=won?'원':/Minor$|^(priceScaled|supply|tax|total)$/.test(key)?currency==='KRW'?'원':' '+currency:'';
    const show=(v:unknown)=>v==null?'—':typeof v==='number'?fmt.format(v/scale)+unit:typeof v==='boolean'?v?'사용':'중지':String(v);
    const numeric=(typeof a==='number'||typeof b==='number')&&(a==null||typeof a==='number')&&(b==null||typeof b==='number');
    const delta=numeric?Number(b??0)-Number(a??0):0;
    result.push({label,before:show(a),after:show(b),delta:delta?(delta>0?'+':'')+show(delta):'—'});
  };
  function walk(a:Fields,b:Fields,prefix:string,currency:string){
    for(const k of new Set([...Object.keys(a),...Object.keys(b)])){
      if(ignored.test(k)&&!(k==='itemId'&&prefix.includes('조합 구성')&&!a.code&&!b.code))continue;
      const x=a[k],y=b[k],label=prefix+(labels[k]||(/^\d+$/.test(k)?String(Number(k)+1):k));
      if((x&&typeof x==='object')||(y&&typeof y==='object')){
        walk((x||{}) as Fields,(y||{}) as Fields,label+' · ',currency);
      }else add(label,x,y,k,currency);
    }
  }
  for(const {path,before,after} of entries){
    const r=after||before||{},currency=String(r.currency||'KRW');
    const title=[r.name,r.warehouseName].filter(Boolean).join(' · ');
    if(typeof r.beforeQuantity==='number'&&typeof r.afterQuantity==='number'){
      const key=JSON.stringify([r.itemId||r.code,r.warehouseId||r.warehouseName]);
      const e=r.effect as Fields|undefined;
      const context=[r.partnerName,r.sourceDocumentNo].filter(Boolean).join(' · ');
      const prefix=context?context+' · ':'';
      const unit=currency==='KRW'?'원':' '+currency;
      effect(prefix+'매출 공급가액',e?.salesKRW,'원');
      effect(prefix+'매출원가',e?.cogsKRW,'원');
      if(!r.bundleParentId){
        const label=prefix+'거래 합계 ('+currency+')';
        effect(label,r.total,unit);
        effect(label,r.refundTotal,unit,-1);
      }
      stocks.set(key,{title,first:stocks.get(key)?.first||r,last:r});
      continue;
    }
    if(path?.startsWith('erpInventory/')&&entries.some(e=>e.after?.itemId===r.itemId&&e.after?.warehouseId===r.warehouseId&&typeof e.after?.beforeQuantity==='number'))continue;
    walk(before||{},after||{},title?title+' · ':'',currency);
  }
  for(const {title,first,last} of stocks.values()){
    add(title+' · 재고 수량',first.beforeQuantity,last.afterQuantity,'quantity','KRW');
    add(title+' · 재고금액',first.beforeValue,last.afterValue,'value','KRW');
  }
  for(const [label,{amount,unit}] of effects){
    if(fmt.format(Math.abs(amount))==='0')continue;
    result.push({label,before:'—',after:'—',delta:(amount>0?'+':'')+fmt.format(amount)+unit});
  }
  return result;
}
