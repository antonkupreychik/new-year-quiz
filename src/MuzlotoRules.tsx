import { ArrowLeft, Maximize } from "lucide-react";

export default function MuzlotoRules({onBack}:{onBack:()=>void}){
  async function toggleFullscreen(){
    try{
      if(document.fullscreenElement)await document.exitFullscreen();
      else await document.documentElement.requestFullscreen?.();
    }catch{/* Some TV browsers already run in fullscreen and do not expose this API. */}
  }
  return <section className="muzloto-screen" aria-label="Правила музыкального лото">
    <header className="muzloto-toolbar">
      <button className="btn tv-tool" type="button" onClick={onBack}><ArrowLeft size={21}/> Назад к квизу</button>
      <button className="btn tv-tool iconbtn" type="button" title="Полноэкранный режим" aria-label="Полноэкранный режим" onClick={toggleFullscreen}><Maximize size={21}/></button>
    </header>
    <div className="muzloto-poster">
      <img src="/muzloto-rules.jpg" width={1920} height={1080} alt="Музлото. Возьми билет и ручку: у каждого карточка из 25 клеток. Слушай песни в случайном порядке. Узнал песню или исполнителя, который есть в билете — зачеркни совпадение. Побеждает тот, кто первым зачеркнёт все 25 клеток и крикнет «ЛОТО!». Ведущий проверяет билет."/>
    </div>
  </section>
}
