import {useId, useState} from 'react';
import type {PartnerChoice} from './useErpPartners';

const normalize = (text:string) => text.normalize('NFKC').replace(/\s+/g,'').toLowerCase();

export function ErpPartnerPicker({entity="거래처",rows,value,onSelect,input,more,loading,loadMore,filter=false,label,allowNew=false,optional=false,search,onSearch,error,fallback,disabled,requiredMark=false}: {
  entity?:'품목'|'거래처';label?:string;allowNew?:boolean;optional?:boolean;search?:string;onSearch?:(text:string)=>void;
  disabled?:boolean;error?:string;fallback?:string;requiredMark?:boolean;
  rows:PartnerChoice[]; value:string; onSelect:(id:string)=>void;
  filter?:boolean; input?:(node:HTMLInputElement|null)=>void; more?:boolean; loading?:boolean; loadMore?:()=>void;
}) {
  const id=useId();
  const [query,setQuery]=useState<string|null>(null);
  const [open,setOpen]=useState(false);
  const [active,setActive]=useState(-1);
  const text=onSearch?search??'':query??'';
  const term=normalize(text);
  const first=filter?[{id:'',label:'전체 거래처'}]:allowNew?[{id:'NEW',label:'새 거래처 입력'}]:[];
  const display=(row:PartnerChoice)=>[row.code,row.name].filter(Boolean).join(' · ');
  const options=[...first,...rows
    .filter(row=>!term||normalize(row.name).includes(term)||normalize(row.code||'').includes(term)||normalize(row.alias||'').includes(term))
    .map(row=>({id:row.id,label:display(row)}))];
  const current=options.find(row=>row.id===value);
  function close(){setOpen(false);setActive(-1);}
  function choose(index:number){
    const row=options[index];if(!row)return;
    onSearch?.('');onSelect(row.id);setQuery(null);close();
  }
  return <div className="wf-field erp-item-picker" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))close();}}>
    <label htmlFor={id}>{label??(filter?'조회 거래처':'거래처 *')}{requiredMark&&<span aria-hidden="true"> *</span>}</label>
    <input aria-label={label} disabled={disabled} id={id} ref={node=>{input?.(node);node?.setCustomValidity(text&&!value&&!onSearch?'검색 결과에서 '+entity+'를 선택하세요.':'');}} className="wf-input" role="combobox" autoComplete="off" required={!filter&&!optional}
      placeholder={entity+'명 또는 코드 일부 입력'} value={text||(open&&value===''?'':current?.label||fallback||'')}
      aria-expanded={open} aria-controls={open?id+'-list':undefined} aria-autocomplete="list"
      aria-activedescendant={open&&active>=0?id+'-'+active:undefined}
      onFocus={e=>{setOpen(true);e.target.select();}} onClick={()=>setOpen(true)}
      onChange={e=>{if(more)loadMore?.();if(value||filter)onSelect('');onSearch?.(e.target.value);setQuery(e.target.value);setOpen(true);setActive(-1);}}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing)return;
        if(e.key==='Escape'){e.preventDefault();close();}
        if(e.key==='Enter'&&open){const index=active>=0?active:term?first.length:-1;if(options[index]){e.preventDefault();choose(index);}else if(!onSearch)e.preventDefault();}
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){
          e.preventDefault();setOpen(true);
          const next=active<0?(term&&options.length>first.length?first.length:0):Math.max(0,Math.min(options.length-1,active+(e.key==='ArrowDown'?1:-1)));
          setActive(next);document.getElementById(id+'-'+next)?.scrollIntoView({block:'nearest'});
        }
      }}/>
    {open&&<div className="erp-item-options">
      <div role="listbox" id={id+'-list'} aria-label={entity+' 검색 결과'}>
        {options.map((row,index)=><button key={row.id} id={id+'-'+index} data-partner={entity==='거래처'?row.id:undefined}
          type="button" role="option" className="erp-item-option" tabIndex={-1}
          aria-selected={active===index||(active<0&&value===row.id)}
          disabled={disabled} onMouseDown={e=>e.preventDefault()} onClick={()=>choose(index)}>{row.label}</button>)}
      </div>
      {options.length===first.length&&!loading&&<p role="status">{more?'불러온 목록에 일치하는 거래처가 없습니다.':entity==='품목'?'일치하는 품목이 없습니다.':'일치하는 거래처가 없습니다.'}</p>}
      {loading&&<small role="status">거래처 검색 중…</small>}
      {more&&!loading&&<button type="button" className="wf-btn" onClick={loadMore}>거래처 더 불러오기</button>}
    </div>}
    {error&&<small role="alert">{error}</small>}
    {text&&!value&&!onSearch&&<small>검색 결과에서 {entity}를 선택하세요.</small>}
  </div>;
}
