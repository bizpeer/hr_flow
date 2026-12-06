import type {ComponentPropsWithoutRef} from 'react';
import {groupDecimal} from '../utils/erpTradeChanges';

type Props=Omit<ComponentPropsWithoutRef<'input'>,'value'|'onChange'> & {value:string;onValue:(raw:string)=>void};
export function ErpDecimalInput({value,onValue,...props}:Props){
  return <input {...props} inputMode="decimal" value={groupDecimal(value)}
    onPaste={e=>{
      const text=e.clipboardData.getData('text').trim();
      if(text.includes(',')&&!/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(text))e.preventDefault();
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
