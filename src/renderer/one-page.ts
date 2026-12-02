/**
 * One-page sites: the page holds every page of the spec as a group
 * (`[data-page-group]`, in `<main>`). It is shown whole; a click on a link of
 * the header menu that points at a group shows that group alone, from its top
 * (CSS fades it in), and any scroll (wheel, swipe, keys) brings the whole page
 * back with that group kept in place. Plain ES5 in the `<head>`, no server and
 * no library, so the export carries it as it is. It must contain no `</script`.
 *
 * - A scroll in the first half second after a click is ignored: it is the
 *   momentum of the click, not a new wish.
 * - Keys typed into a field, or a select, never bring the page back.
 * - The browser's back button follows the address (`#about`, or none).
 */
export const ONE_PAGE_SCRIPT = `(function(){var d=document,t=0;
function run(){var m=d.querySelector("main");if(!m)return;
function sel(i){return d.getElementById(i)}
function clear(){var a=m.querySelectorAll("[data-active]");for(var i=0;i<a.length;i++)a[i].removeAttribute("data-active")}
function show(id){var g=id&&sel(id);if(!g||!g.hasAttribute("data-page-group"))return false;
clear();g.setAttribute("data-active","");m.setAttribute("data-single","");t=Date.now();
try{window.scrollTo(0,0)}catch(e){}return true}
function whole(){if(!m.hasAttribute("data-single"))return;
var a=m.querySelector("[data-active]");m.removeAttribute("data-single");clear();
if(a&&a.scrollIntoView)a.scrollIntoView()}
function hash(){return location.hash.replace(/^#/,"")}
d.addEventListener("click",function(e){var n=e.target&&e.target.closest?e.target.closest(".site-header a[href^='#']"):null;
if(!n)return;var id=n.getAttribute("href").slice(1);
if(show(id)){e.preventDefault();try{history.pushState(null,"","#"+id)}catch(x){}}});
function away(){if(Date.now()-t>500)whole()}
d.addEventListener("wheel",away,{passive:true});
d.addEventListener("touchmove",away,{passive:true});
d.addEventListener("keydown",function(e){
var n=e.target&&e.target.tagName;if(n==="INPUT"||n==="TEXTAREA"||n==="SELECT"||(e.target&&e.target.isContentEditable))return;
if(/^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End| )$/.test(e.key))away()});
window.addEventListener("popstate",function(){if(!show(hash()))whole()});
show(hash())}
if(d.readyState==="loading")d.addEventListener("DOMContentLoaded",run);else run()})();`;
