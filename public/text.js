export const topicLimit=16, wordLimit=8;
const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null;

// Count a composed character (e.g. a family emoji) once, including on paste.
export function characters(text){
  return segmenter?Array.from(segmenter.segment(text),item=>item.segment):Array.from(text);
}

export function validText(text,limit){
  return typeof text==='string' && !/[\u0000-\u001f\u007f\u2028\u2029]/u.test(text) &&
    characters(text).length<=limit;
}

export function bindLimit(input,limit,onChange){
  const counter=input.form.querySelector('.char-count');
  function update(event){
    if(event?.isComposing)return;
    const chars=characters(input.value.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/gu,' '));
    const value=chars.slice(0,limit).join('');
    if(input.value!==value)input.value=value;
    counter.textContent=Math.min(chars.length,limit)+' / '+limit;
    counter.classList.toggle('at-limit',chars.length>=limit);
    onChange?.();
  }
  input.addEventListener('input',update);
  input.addEventListener('compositionend',update);
  update();
}
