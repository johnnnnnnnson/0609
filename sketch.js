let video;
let drawingPath = [];
let uiWidth = 250; // 側邊引導專區寬度

// 遊戲狀態與 ml5.js 變數
let gameState = "START"; // "START" (起始畫面) 或 "PLAYING" (遊戲主畫面)
let handPose;
let hands = [];
let isModelReady = false;

// 遊戲物件變數
let tasks = []; // 儲存左右手的圖形任務
const HOVER_THRESHOLD = 30; // 停頓 30 幀 (約 0.5 秒) 以確認連線
let score = 0; // 遊戲分數
let level = 1; // 遊戲關卡 (決定難度)
let timeLeft = 60; // 倒數計時
let lastTimeCheck = 0; // 紀錄上次更新時間的毫秒數
let startHoverFrames = 0; // 開始畫面停頓幀數
const START_HOVER_THRESHOLD = 60; // 停頓 60 幀 (約 1 秒) 進入遊戲

function setup() {
  // 調整畫布
  createCanvas(windowWidth, windowHeight);
  // 初始化攝影機
  video = createCapture(VIDEO);
  video.size(640, 480); // 明確設定攝影機解析度，避免 ml5 抓到長寬為 0 的影像
  video.hide(); // 隱藏原本的 HTML 影片元素，將由 p5.js 接管繪製
  
  // 初始化 ml5.js Handpose 模型
  handPose = ml5.handPose(video, () => {
    isModelReady = true;
    console.log("Handpose 模型載入完成！");
    
    // 確保模型完全載入後，才開始持續偵測視訊畫面中的手部
    handPose.detectStart(video, (results) => {
      hands = results;
    });
  });
}

// 產生左右手雙重任務
function spawnTasks() {
  tasks = [];
  let gameWidth = width - uiWidth;
  
  // 隨難度增加邊數 (從 3 邊開始，每兩關增加 1 邊，最多 8 邊)
  let sides = min(3 + floor((level - 1) / 2), 8); 
  
  // 左手任務 (畫面左半邊，青色)
  tasks.push(createShapeTask("Left", gameWidth / 4, height / 2, sides, color(0, 255, 255)));
  // 右手任務 (畫面右半邊，洋紅色)
  tasks.push(createShapeTask("Right", gameWidth * 3 / 4, height / 2, sides, color(255, 100, 255)));
}

function createShapeTask(handType, cx, cy, sides, col) {
  let shape = [];
  let r = random(80, 150);
  for (let i = 0; i < sides; i++) {
    let angle = map(i, 0, sides, 0, TWO_PI) - HALF_PI; // 從正上方開始
    let angleOffset = random(-0.2, 0.2); // 角度偏移，增加不規則感
    shape.push({ x: cx + r * cos(angle + angleOffset), y: cy + r * sin(angle + angleOffset) });
  }
  shape.push({ x: shape[0].x, y: shape[0].y }); // 封閉圖形
  
  return {
    shape: shape, targetIndex: 0, hoverFrames: 0, requiredHand: handType,
    activeFingerPos: null, completed: false, color: col
  };
}

function drawGameScreen() {
  
  let gameWidth = width - uiWidth; // 計算左側遊戲區的寬度
  
  // 計時器邏輯
  if (millis() - lastTimeCheck > 1000) {
    timeLeft--;
    lastTimeCheck = millis();
    if (timeLeft <= 0) {
      gameState = "GAMEOVER";
    }
  }

  // ===============================
  // 1. 遊戲主畫面 (攝影機與軌跡)
  // ===============================
  // 將攝影機畫面水平翻轉，讓玩家操作時像照鏡子一樣直覺
  push();
  translate(gameWidth, 0);
  scale(-1, 1);
  // 讓攝影機畫面填滿遊戲區 (動態適應視窗大小)
  image(video, 0, 0, gameWidth, height);
  pop();
  
  // 繪製手部骨架，並根據左右手給予不同顏色
  for (let i = 0; i < hands.length; i++) {
    let hand = hands[i];
    // p5.js 翻轉後，左手與右手的標籤會對應物理位置，用不同顏色區分
    let col = hand.handedness === "Left" ? color(0, 255, 255) : color(255, 100, 255);
    drawHandSkeleton(hand, gameWidth, height, col);
  }
  
  // 更新與檢查左右手任務進度
  updateTasks(gameWidth, height);
  
  drawTasks();
  
  // ===============================
  // 2. 側邊引導專區 UI
  // ===============================
  fill(240);
  noStroke();
  rect(gameWidth, 0, uiWidth, height);
  
  fill(50);
  textAlign(CENTER, CENTER);
  let uiCenterX = gameWidth + (uiWidth / 2); // UI 專區的中心 X 座標
  
  textSize(28);
  text("補牆大師", uiCenterX, 50);
  
  textSize(24);
  text("關卡: " + level, uiCenterX, 120);
  
  // 顯示分數
  fill(100);
  text("分數: " + score, uiCenterX, 170);
  
  // 顯示時間
  if (timeLeft <= 10) fill(255, 50, 50); // 剩下 10 秒時變紅色警告
  else fill(50);
  text("時間: " + timeLeft + "s", uiCenterX, 220);

  textSize(16);
  fill(150);
  text("青手對青點，紫手對紫點\n停頓鎖定，移動拉線\n(隱藏未來路徑)", uiCenterX, 300);
}

function drawTasks() {
  for (let t of tasks) {
    if (t.completed) {
      // 完成時畫出實心圖形
      fill(t.color.levels[0], t.color.levels[1], t.color.levels[2], 100);
      stroke(t.color);
      strokeWeight(4);
      beginShape();
      for (let pt of t.shape) vertex(pt.x, pt.y);
      endShape(CLOSE);
      continue;
    }

    // 1. 畫已經連好的線
    stroke(t.color);
    strokeWeight(8);
    noFill();
    beginShape();
    for (let i = 0; i < t.targetIndex; i++) {
      vertex(t.shape[i].x, t.shape[i].y);
    }
    endShape();
    
    // 2. 畫正在連的動態半透明線
    if (t.targetIndex > 0 && t.activeFingerPos) {
      stroke(t.color.levels[0], t.color.levels[1], t.color.levels[2], 150);
      let lastPt = t.shape[t.targetIndex - 1];
      line(lastPt.x, lastPt.y, t.activeFingerPos.x, t.activeFingerPos.y);
    }

    // 3. 畫目前的目標點 (隱藏未來的點)
    let pt = t.shape[t.targetIndex];
    if (pt) {
      noStroke();
      fill(t.color);
      circle(pt.x, pt.y, 40);

      // 停頓進度條
      if (t.hoverFrames > 0) {
        stroke(255);
        strokeWeight(4);
        noFill();
        let progressAngle = map(t.hoverFrames, 0, HOVER_THRESHOLD, 0, TWO_PI);
        arc(pt.x, pt.y, 60, 60, -HALF_PI, -HALF_PI + progressAngle);
      }
    }
  }
}

// 獨立更新左右手任務
function updateTasks(gameWidth, gameHeight) {
  if (tasks.length === 0) return;

  // 依照左右手整理食指座標
  let indexFingers = {};
  for (let i = 0; i < hands.length; i++) {
    let hand = hands[i];
    let pt = hands[i].keypoints[8]; // 節點 8 是食指指尖
    let mappedX = map(pt.x, 0, video.width || 640, 0, gameWidth);
    let mappedY = map(pt.y, 0, video.height || 480, 0, gameHeight);
    indexFingers[hand.handedness] = { x: gameWidth - mappedX, y: mappedY }; // 水平翻轉
  }
  
  let allCompleted = true;
  
  for (let t of tasks) {
    if (t.completed) continue;
    allCompleted = false;

    t.activeFingerPos = null;
    let isHovering = false;
    let targetPt = t.shape[t.targetIndex];
    
    // 只抓取對應手的食指
    let finger = indexFingers[t.requiredHand];
    if (finger) {
      t.activeFingerPos = finger; // 用於畫牽引線
      if (dist(finger.x, finger.y, targetPt.x, targetPt.y) < 50) {
        isHovering = true;
      }
    }

    if (isHovering) {
      t.hoverFrames++;
      if (t.hoverFrames >= HOVER_THRESHOLD) {
        t.targetIndex++; // 成功停頓，目標推進
        t.hoverFrames = 0;
      
        if (t.targetIndex >= t.shape.length) {
          t.completed = true;
          score += 25 + (level * 5); // 單一圖形完成加分
        }
      }
    } else {
      t.hoverFrames = Math.max(0, t.hoverFrames - 2);
    }
  }
  
  // 如果所有任務 (左右手) 都畫完了
  if (tasks.length > 0 && allCompleted) {
    level++; 
    timeLeft += 5; 
    tasks = []; // 暫時清空
    setTimeout(spawnTasks, 1000); // 1秒後產生新關卡
  }
}

function drawStartScreen() {
  background(50);
  
  fill(255);
  textAlign(CENTER, CENTER);
  textSize(64);
  text("補牆大師", width / 2, height / 2 - 100);
  
  textSize(24);
  if (isModelReady) {
    let bothHandsOpen = false;
    
    // 檢查是否偵測到兩隻手，並且兩隻手都是張開的狀態 (比五)
    if (hands.length >= 2 && isHandOpen(hands[0]) && isHandOpen(hands[1])) {
      bothHandsOpen = true;
    }

    if (bothHandsOpen) {
      startHoverFrames++;
      fill(100, 255, 100);
      noStroke();
      text("保持雙手張開！即將開始...", width / 2, height / 2 + 20);
      
      // 繪製進度條
      let barWidth = 300;
      let barHeight = 20;
      let progress = constrain(startHoverFrames / START_HOVER_THRESHOLD, 0, 1);
      
      noFill();
      stroke(255);
      strokeWeight(2);
      rect(width / 2 - barWidth / 2, height / 2 + 80, barWidth, barHeight, 10);
      
      noStroke();
      fill(100, 255, 100);
      rect(width / 2 - barWidth / 2, height / 2 + 80, barWidth * progress, barHeight, 10);
      
      if (startHoverFrames >= START_HOVER_THRESHOLD) {
        startGame();
      }
    } else {
      startHoverFrames = Math.max(0, startHoverFrames - 2); // 沒比五就遞減
      fill(255, 200, 100);
      noStroke();
      text("請將「雙手」出現在螢幕前並「張開手掌 (比五)」以開始", width / 2, height / 2 + 20);
    }
  } else {
    fill(255, 200, 100);
    noStroke();
    text("正在載入手部辨識模型，請稍候...", width / 2, height / 2 + 20);
  }
}

function drawGameOverScreen() {
  background(50);
  
  fill(255);
  textAlign(CENTER, CENTER);
  textSize(64);
  text("時間到！", width / 2, height / 2 - 60);
  
  textSize(32);
  fill(255, 200, 0);
  text("最終分數: " + score, width / 2, height / 2 + 20);
  
  textSize(24);
  fill(200);
  text("點擊畫面重新開始", width / 2, height / 2 + 80);
}

function draw() {
  if (gameState === "START") {
    drawStartScreen();
  } else if (gameState === "PLAYING") {
    drawGameScreen();
  } else if (gameState === "GAMEOVER") {
    drawGameOverScreen();
  }
}

function startGame() {
  gameState = "PLAYING";
  score = 0;        // 分數歸零
  level = 1;        // 關卡重置
  timeLeft = 60;    // 重置時間為 60 秒
  lastTimeCheck = millis(); // 記錄開始時間
  startHoverFrames = 0; // 重置停頓計時
  handStates = {
    "Left": { points: [], hoverFrames: 0, lastPos: null, cooldown: false, currentPos: null },
    "Right": { points: [], hoverFrames: 0, lastPos: null, cooldown: false, currentPos: null }
  };
  spawnTasks();     // 產生雙手圖形
}

function mousePressed() {
  // 遊戲結束時點擊重新開始
  if (gameState === "GAMEOVER" && isModelReady) {
    startGame();
  }
}


// 繪製手部骨架 (包含關節點與連線)
function drawHandSkeleton(hand, gameWidth, gameHeight, col) {
  let keypoints = hand.keypoints;
  
  // 輔助函式：將攝影機座標轉換到遊戲畫面座標 (包含水平翻轉)
  function getMappedPoint(index) {
    let pt = keypoints[index];
    let mappedX = map(pt.x, 0, video.width || 640, 0, gameWidth);
    let mappedY = map(pt.y, 0, video.height || 480, 0, gameHeight);
    return {
      x: gameWidth - mappedX, // 水平翻轉
      y: mappedY
    };
  }

  // 定義手指與手掌的關節連接順序 (依照 ml5.js Handpose 節點編號)
  let connections = [
    [0, 1, 2, 3, 4],      // 節點 0 到 4 串接
    [5, 6, 7, 8],         // 節點 5 到 8 串接
    [9, 10, 11, 12],      // 節點 9 到 12 串接
    [13, 14, 15, 16],     // 節點 13 到 16 串接
    [17, 18, 19, 20]      // 節點 17 到 20 串接
  ];

  // 1. 畫骨架連線
  stroke(col); // 使用專屬顏色
  strokeWeight(4);
  for (let finger of connections) {
    for (let i = 0; i < finger.length - 1; i++) {
      let p1 = getMappedPoint(finger[i]);
      let p2 = getMappedPoint(finger[i + 1]);
      line(p1.x, p1.y, p2.x, p2.y);
    }
  }

  // 2. 畫關節點
  noStroke();
  fill(col); 
  for (let i = 0; i < keypoints.length; i++) {
    let p = getMappedPoint(i);
    circle(p.x, p.y, 10);
  }
}

// 檢查手掌是否張開 (比五)
function isHandOpen(hand) {
  let kp = hand.keypoints;
  // 檢查食、中、無、小指的指尖(tip)是否比第二關節(pip)距離手腕更遠
  let fingers = [
    { tip: 8, pip: 6 },   // 食指
    { tip: 12, pip: 10 }, // 中指
    { tip: 16, pip: 14 }, // 無名指
    { tip: 20, pip: 18 }  // 小指
  ];
  for (let f of fingers) {
    let dTip = dist(kp[0].x, kp[0].y, kp[f.tip].x, kp[f.tip].y);
    let dPip = dist(kp[0].x, kp[0].y, kp[f.pip].x, kp[f.pip].y);
    if (dTip < dPip) return false; // 只要有一根手指彎曲，就不算張開
  }
  return true; // 所有檢查的手指皆為伸直狀態
}

// 監聽視窗大小改變事件，確保永遠保持滿版
function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}
