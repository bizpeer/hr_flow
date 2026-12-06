import {useEffect,useState} from 'react';
import {erpChoices} from '../services/erpAccountService';

export type PartnerChoice={id:string;name:string;code?:string;alias?:string};
export function reportPartners(names:Iterable<[string,string]>,directory:PartnerChoice[]){
  const index=new Map(directory.map(p=>[p.id,p]));
  return Array.from(names,([id,name])=>({id,name,code:index.get(id)?.code,alias:index.get(id)?.name})).filter(p=>p.id);
}
export function useErpPartners(companyId:string){
  const [state,set]=useState<{companyId:string;rows:PartnerChoice[];error?:string}>();
  useEffect(()=>{
    let active=true;
    void erpChoices(companyId,'partners').then(rows=>{if(active)set({companyId,rows});})
      .catch(()=>{if(active)set({companyId,rows:[],error:'거래처 목록을 불러오지 못했습니다. 새로고침해 주세요.'});});
    return ()=>{active=false;};
  },[companyId]);
  return state?.companyId===companyId?{...state,loading:false}:{rows:[],loading:true,error:''};
}