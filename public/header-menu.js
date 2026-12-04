// Shared by the task board, account and map. Both choices are normal same-origin links.
const root=document.querySelector('.ow-header .add-menu')
if(root){
 const trigger=root.querySelector('button'),menu=root.querySelector('[role=menu]'),items=[...menu.querySelectorAll('a')]
 function close(restore=false){
  if(menu.hidden)return
  menu.hidden=true;trigger.setAttribute('aria-expanded','false')
  if(restore)trigger.focus({preventScroll:true})
 }
 function open(index=0){menu.hidden=false;trigger.setAttribute('aria-expanded','true');items[index].focus({preventScroll:true})}
 trigger.addEventListener('click',()=>menu.hidden?open():close(true))
 root.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!menu.hidden){e.preventDefault();close(true);return}
  if(e.key==='Tab'){if(!menu.hidden)close(true);return}
  if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
  e.preventDefault()
  const i=items.indexOf(document.activeElement),last=items.length-1
  open(e.key==='Home'?0:e.key==='End'?last:menu.hidden?(e.key==='ArrowDown'?0:last):(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length)
 })
 menu.addEventListener('click',()=>close(true))
 document.addEventListener('pointerdown',e=>{if(!root.contains(e.target))close(menu.contains(document.activeElement))})
 document.addEventListener('focusin',e=>{if(!root.contains(e.target))close()})
 window.addEventListener('pageshow',()=>close())
}
