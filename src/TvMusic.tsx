import { useEffect, useRef, useState } from "react";
import { Music, VolumeX } from "lucide-react";

const levelFor = (phase: string) => phase === "question" ? .38 : phase === "reveal" ? .12 : .85;
export default function TvMusic({phase,silent=false}:{phase:string;silent?:boolean}){
  const audio=useRef<HTMLAudioElement>(null);
  const [playing,setPlaying]=useState(false);
  const [volume,setVolume]=useState(()=>{
    try {const saved=localStorage.getItem("quiz-music-volume");return saved===null?55:Math.max(0,Math.min(100,Number(saved)||0))}catch{return 55}
  });
  const [error,setError]=useState("");
  useEffect(()=>{
    if(audio.current)audio.current.volume=silent?0:volume/100*levelFor(phase);
    try{localStorage.setItem("quiz-music-volume",String(volume))}catch{}
  },[phase,volume,silent]);
  async function toggle(){
    const a=audio.current;if(!a)return;
    if(!a.paused){a.pause();return;}
    setError("");
    try{a.volume=silent?0:volume/100*levelFor(phase);await a.play()}catch{setError("Не удалось включить музыку. Проверь звук и повтори.");}
  }
  return <div className="music-controls">
    <audio ref={audio} src="/quiz-music.mp3" preload="none" loop onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onError={()=>{setPlaying(false);setError("Музыка недоступна.");}}/>
    <button className={"btn tv-tool "+(playing?"music-active":"")} onClick={toggle} aria-pressed={playing} title={playing?"Выключить музыку":"Включить музыку"}>{playing?<Music size={20}/>:<VolumeX size={20}/>}<span>{playing?"Музыка вкл.":"Музыка"}</span></button>
    {playing&&<input type="range" min="0" max="100" step="5" value={volume} aria-label="Громкость музыки" title="Громкость музыки" onChange={e=>setVolume(Number(e.target.value))}/>}
    {error&&<span className="music-error" role="alert">{error}</span>}
  </div>
}
