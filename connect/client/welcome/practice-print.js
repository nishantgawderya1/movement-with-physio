const printButton = document.getElementById('print-brief')
printButton.hidden = false
printButton.addEventListener('click', () => window.print())
