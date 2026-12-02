/* Nextdoor pixel (ad account "Solar Review @ FixMy.Energy", added 2026-12-02 per Dennis).
   One shared file so every public page loads the same code. Pages call window.ndpTrack(name) for events. */
!function(e,n){var t,p;e.ndp||((t=e.ndp=function(){
t.handleRequest?t.handleRequest.apply(t,arguments):t.queue.push(arguments)
}).queue=[],t.v=1,(p=n.createElement(e="script")).async=!0,
p.src="https://ads.nextdoor.com/public/pixel/ndp.js?id=5e08e33d-fd98-4b4b-9161-a0e1ad1a2ab9",
(n=n.getElementsByTagName(e)[0]).parentNode.insertBefore(p,n))
}(window,document);
ndp('init','5e08e33d-fd98-4b4b-9161-a0e1ad1a2ab9',{});
ndp('track','PAGE_VIEW');
window.ndpTrack=function(ev){try{ndp('track',ev);}catch(e){}};
