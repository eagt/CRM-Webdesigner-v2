/**
 * The theme switch of a site that has a dark palette (P3.13), as one small
 * plain script. Written into the `<head>` by the page, so it runs before the
 * first paint: a saved choice is applied at once and the page never flashes the
 * wrong colours. It needs no server and no library, so an export runs it as it
 * is.
 *
 * - The choice is `light` or `dark`, kept in `localStorage` under `theme`. Any
 *   other saved value is ignored. A browser that refuses storage still
 *   switches, it just does not remember.
 * - With no saved choice nothing is set, and the stylesheet follows the
 *   visitor's device (`prefers-color-scheme`); the button starts in step with it.
 * - The button (`[data-theme-toggle]`) is hidden in the markup and shown here,
 *   so a visitor without JavaScript never sees a button that does nothing.
 *   `aria-pressed` is `true` while the theme is dark.
 *
 * Plain ES5 on purpose: it is not compiled, and it must contain no `</script`.
 */
export const THEME_SCRIPT = `(function(){var d=document,r=d.documentElement,k="theme";
try{var s=localStorage.getItem(k);if(s==="dark"||s==="light")r.setAttribute("data-theme",s)}catch(e){}
function dark(){var t=r.getAttribute("data-theme");if(t)return t==="dark";return!!(window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches)}
d.addEventListener("DOMContentLoaded",function(){var b=d.querySelector("[data-theme-toggle]");if(!b)return;
b.hidden=false;b.setAttribute("aria-pressed",dark()?"true":"false");
b.addEventListener("click",function(){var n=dark()?"light":"dark";r.setAttribute("data-theme",n);
try{localStorage.setItem(k,n)}catch(e){}b.setAttribute("aria-pressed",n==="dark"?"true":"false")})})})();`;
