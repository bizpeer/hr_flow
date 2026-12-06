import {useId, useState} from 'react';
import type {ErpRecord} from '../services/erpService';

const normalize = (text:string) => text.normalize('NFKC').replace(/\s+/g,'').toLowerCase();

export function ErpPartnerPicker({rows,value,onSelect,input,more,loading,loadMore,filter=false}: {
  rows:ErpRecord[]; value:string; onSelect:(id:string)=>void;
  filter?:boolean; input?:(node:HTMLInputElement|null)=>void; more?:boolean; loading?:boolean; loadMore?:()=>void;
}) {
  const id=useId();
  const [query,setQuery]=useState<string|null>(null);
  const [open,setOpen]=useState(false);
  const [active,setActive]=useState(-1);
  const term=normalize(query||'');
  const options=[filter?{id:'',label:'전체 거래처'}:{id:'NEW',label:'새 거래처 입력'},...rows
    .filter(row=>!term||normalize(row.name).includes(term)||normalize(row.code).includes(term))
    .map(row=>({id:row.id,label:row.code+' · '+row.name}))];
  const current=options.find(row=>row.id===value);
  function close(){setOpen(false);setActive(-1);}
  function choose(index:number){
    const row=options[index];if(!row)return;
    onSelect(row.id);setQuery(null);close();
  }
  return <div className="wf-field erp-item-picker" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))close();}}>
    <label htmlFor={id}>{filter?'조회 거래처':'거래처 *'}</label>
    <input id={id} ref={node=>{input?.(node);node?.setCustomValidity(query&&!value?'검색 결과에서 거래처를 선택하세요.':'');}} className="wf-input" role="combobox" autoComplete="off" required={!filter}
      placeholder="거래처명 또는 코드 일부 입력" value={query??current?.label??''}
      aria-expanded={open} aria-controls={open?id+'-list':undefined} aria-autocomplete="list"
      aria-activedescendant={open&&active>=0?id+'-'+active:undefined}
      onFocus={e=>{setOpen(true);e.target.select();}} onClick={()=>setOpen(true)}
      onChange={e=>{if(more)loadMore?.();setQuery(e.target.value);if(value||filter)onSelect('');setOpen(true);setActive(-1);}}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing)return;
        if(e.key==='Escape'){e.preventDefault();close();}
        if(e.key==='Enter'&&open){e.preventDefault();choose(active>=0?active:term?1:-1);}
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){
          e.preventDefault();setOpen(true);
          const next=active<0?(term&&options.length>1?1:0):Math.max(0,Math.min(options.length-1,active+(e.key==='ArrowDown'?1:-1)));
          setActive(next);document.getElementById(id+'-'+next)?.scrollIntoView({block:'nearest'});
        }
      }}/>
    {open&&<div className="erp-item-options">
      <div role="listbox" id={id+'-list'} aria-label="거래처 검색 결과">
        {options.map((row,index)=><button key={row.id} id={id+'-'+index} data-partner={row.id}
          type="button" role="option" className="erp-item-option" tabIndex={-1}
          aria-selected={active===index||(active<0&&value===row.id)}
          onMouseDown={e=>e.preventDefault()} onClick={()=>choose(index)}>{row.label}</button>)}
      </div>
      {options.length===1&&<p role="status">{more?'불러온 목록에 일치하는 거래처가 없습니다.':'일치하는 거래처가 없습니다.'}</p>}
      {more&&loading&&<small role="status">나머지 거래처 검색 중…</small>}
      {more&&!loading&&<button type="button" className="wf-btn" onClick={loadMore}>거래처 더 불러오기</button>}
    </div>}
    {query&&!value&&<small>검색 결과에서 거래처를 선택하세요.</small>}
  </div>;
}
