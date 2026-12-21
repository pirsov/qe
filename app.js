const GIFTS = {
  1: {
    title: "Подарок",
    text: "Пусть эта ночь будет тихой и тёплой: рядом, без спешки, и с ощущением, что год начинается правильно.",
  },
  2: {
    title: "Подарок",
    text: "Пусть в эту ночь сбудется одно твоё желание. Я рядом, чтобы его исполнить.",
  },
};

const card = document.getElementById("card");
const phaseClosed = document.getElementById("phase-closed");
const phaseChoice = document.getElementById("phase-choice");
const phaseReveal = document.getElementById("phase-reveal");
const openCard = document.getElementById("open-card");
const again = document.getElementById("again");
const chosenGift = document.getElementById("chosen-gift");
const revealNum = document.getElementById("reveal-num");
const revealTitle = document.getElementById("reveal-title");
const revealText = document.getElementById("reveal-text");
const giftButtons = Array.from(document.querySelectorAll(".gift"));

function showPhase(name) {
  card.dataset.phase = name;
  phaseClosed.hidden = name !== "closed";
  phaseChoice.hidden = name !== "choice";
  phaseReveal.hidden = name !== "reveal";
}

function burst(x, y) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return;
  }

  const colors = ["#f3e0a8", "#e8c872", "#ffffff", "#f0b7c2", "#9ad7c0"];
  for (let i = 0; i < 18; i += 1) {
    const spark = document.createElement("span");
    spark.className = "spark";
    spark.style.left = `${x}px`;
    spark.style.top = `${y}px`;
    spark.style.background = colors[i % colors.length];
    spark.style.setProperty("--dx", `${(Math.random() - 0.5) * 180}px`);
    spark.style.setProperty("--dy", `${-40 - Math.random() * 140}px`);
    document.body.appendChild(spark);
    window.setTimeout(() => spark.remove(), 900);
  }
}

function chooseGift(number, event) {
  const gift = GIFTS[number];
  if (!gift) {
    return;
  }

  giftButtons.forEach((button) => {
    const picked = button.dataset.gift === String(number);
    button.classList.toggle("is-picked", picked);
    button.classList.toggle("is-away", !picked);
  });

  const point = event.currentTarget.getBoundingClientRect();
  burst(point.left + point.width / 2, point.top + 24);

  window.setTimeout(() => {
    chosenGift.className = `chosen-gift gift-${number === 1 ? "one" : "two"}`;
    revealNum.textContent = String(number);
    revealTitle.replaceChildren(document.createTextNode(`${gift.title} `));
    const titleNum = document.createElement("span");
    titleNum.className = "title-num";
    titleNum.textContent = String(number);
    revealTitle.appendChild(titleNum);
    revealText.textContent = gift.text;
    showPhase("reveal");
    giftButtons.forEach((button) => {
      button.classList.remove("is-picked", "is-away");
    });
  }, 520);
}

openCard.addEventListener("click", () => {
  showPhase("choice");
});

giftButtons.forEach((button) => {
  button.addEventListener("click", (event) => {
    chooseGift(Number(button.dataset.gift), event);
  });
});

again.addEventListener("click", () => {
  showPhase("choice");
});

function startSnow() {
  const canvas = document.getElementById("snow");
  const context = canvas.getContext("2d");
  const flakes = [];
  let width = 0;
  let height = 0;
  let frame = 0;

  function resize() {
    width = canvas.width = window.innerWidth;
    height = canvas.height = window.innerHeight;
  }

  function makeFlake() {
    return {
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.8 + Math.random() * 2.2,
      s: 0.4 + Math.random() * 1.1,
      w: Math.random() * Math.PI * 2,
    };
  }

  resize();
  for (let i = 0; i < 70; i += 1) {
    flakes.push(makeFlake());
  }

  function draw() {
    context.clearRect(0, 0, width, height);
    context.fillStyle = "rgba(255, 255, 255, 0.85)";
    flakes.forEach((flake) => {
      flake.y += flake.s;
      flake.x += Math.sin(flake.w) * 0.4;
      flake.w += 0.01;
      if (flake.y > height + 4) {
        flake.y = -4;
        flake.x = Math.random() * width;
      }
      context.beginPath();
      context.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
      context.fill();
    });
    frame = window.requestAnimationFrame(draw);
  }

  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    draw();
  }

  window.addEventListener("resize", resize);
  window.addEventListener("pagehide", () => window.cancelAnimationFrame(frame));
}

startSnow();
showPhase("closed");
