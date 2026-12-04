/** 點到 <dialog> 視窗外（背景）時回傳 true。點在視窗內的任何元素都是 false。 */
export function isBackdropClick(event: React.MouseEvent<HTMLDialogElement>): boolean {
  if (event.target !== event.currentTarget) return false;
  const rect = event.currentTarget.getBoundingClientRect();
  return (
    event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom
  );
}
