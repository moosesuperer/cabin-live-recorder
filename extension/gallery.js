const viewer = document.querySelector('.viewer');
const fullPhoto = viewer.querySelector('.full-photo');
const title = document.getElementById('photo-title');

for (const button of document.querySelectorAll('.print')) {
  button.addEventListener('click', () => {
    const image = button.querySelector('img');
    fullPhoto.src = image.src;
    fullPhoto.alt = image.alt;
    title.textContent = button.querySelector('span').textContent;
    viewer.showModal();
  });
}

viewer.querySelector('.close-photo').addEventListener('click', () => viewer.close());
viewer.addEventListener('click', event => {
  if (event.target !== viewer) return;
  const bounds = viewer.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) viewer.close();
});
