// Reveal advanced tools when a direct link or workflow next step points inside them.
function revealHash() {
 const id = location.hash.slice(1);
 if (!id) return;
 const target = document.getElementById(id);
 if (!target) return;
 let parent = target.parentElement;
 while (parent) {
  if (parent.tagName === 'DETAILS') parent.open = true;
  parent = parent.parentElement;
 }
 target.scrollIntoView({block:'start'});
}
window.addEventListener('hashchange', revealHash);
if (location.hash) revealHash();
