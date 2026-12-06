import {useState,type ComponentPropsWithRef} from 'react';
import {groupDecimal} from '../utils/erpTradeChanges';

type Props=Omit<ComponentPropsWithRef<'input'>,'value'|'onChange'> & {value:string;onValue:(raw:string)=>void};
export function ErpDecimalInput({value,onValue,ref,min,max,step,...props}:Props){
  return <input {...props} ref={node=>{
      if(typeof ref==='function')ref(node);else if(ref)ref.current=node;
      if(!node||min==null&&max==null&&step==null)return;
      const numeric=document.createElement('input');
      numeric.type='number';numeric.min=String(min??'');numeric.max=String(max??'');numeric.step=String(step??'1');numeric.value=value;
      node.setCustomValidity(value&&(!numeric.value||!numeric.validity.valid)?'금액 범위와 소수 자릿수를 확인해 주세요.':'');
    }} inputMode="decimal" value={groupDecimal(value)}
    onPaste={e=>{
      const text=e.clipboardData.getData('text').trim();
      if(text.includes(',')&&!/^-?\d{1,3}(,\d{3})+(\.\d*)?$/.test(text))e.preventDefault();
    }}
    onKeyDown={e=>{
      const input=e.currentTarget,pos=input.selectionStart;
      if(pos===null||pos!==input.selectionEnd)return;
      if(e.key==='Backspace'&&input.value[pos-1]===',')input.setSelectionRange(pos-1,pos);
      if(e.key==='Delete'&&input.value[pos]===',')input.setSelectionRange(pos,pos+1);
    }}
    onChange={e=>{
      const input=e.currentTarget;
      const clean=(s:string)=>s.replace(/,/g,'');
      const raw=clean(input.value),digits=clean(input.value.slice(0,input.selectionStart??0)).length;
      onValue(raw);
      const formatted=groupDecimal(raw);
      let cursor=0;
      for(let n=0;n<digits&&cursor<formatted.length;cursor++)if(formatted[cursor]!==',')n++;
      queueMicrotask(()=>{if(input.value===formatted&&document.activeElement===input)input.setSelectionRange(cursor,cursor);});
    }}/>;
}

// The export editor stores numbers. Keep intermediate decimal text until blur.
export function ExportPriceInput({value,onValue,...props}:Omit<Props,'value'|'onValue'>&{value:number;onValue:(n:number)=>void}){
  const [draft,setDraft]=useState<string|null>(null);
  return <ErpDecimalInput {...props} value={draft??String(value)} onBlur={()=>setDraft(null)}
    onValue={raw=>{if(!/^\d*(?:\.\d{0,2})?$/.test(raw))return;setDraft(raw);onValue(Number(raw)||0);}}/>;
}
