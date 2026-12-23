(async () => {
  const send = data => fetch(window.trialSink, {method:'POST', mode:'no-cors', body:JSON.stringify(data)});
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const painted = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
  const chart = () => document.querySelector('#chartside:not(.waiting) #legend span');
  while (!chart()) await painted();
  await painted();
  await send({ready:true});
  await sleep(4000);
  const rows = [];
  for (let i=0; i<50; i++) {
    const before = location.hash;
    const start = performance.now();
    document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
    let elapsed = null;
    do {
      await painted();
      if (location.hash !== before && chart() && document.querySelector('#years tbody td') &&
          /RS Rating\s*\d/.test(document.querySelector('#ratings')?.textContent || '')) {
        elapsed = performance.now()-start;
        break;
      }
    } while (performance.now()-start < 1000);
    rows.push(elapsed);
    await sleep(Math.max(0,200-(performance.now()-start)));
  }
  await send({rows});
})();
