let video;
let drawingPath = [];
let uiWidth = 250; // 側邊引導專區寬度

// 遊戲狀態與 ml5.js 變數
let gameState = "START"; // "START" (起始畫面) 或 "PLAYING" (遊戲主畫面)
let handPose;
let hands = [];
let isModelReady = false;

// 遊戲物件變數
let holes = []; // 儲存牆壁上的破洞
let score = 0;  // 遊戲分數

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

// 隨機產生破洞的函式
function spawnHoles() {
  holes = [];
  let gameWidth = width - uiWidth;
  // 隨機產生 5 個破洞
  for (let i = 0; i < 5; i++) {
    holes.push({ x: random(50, gameWidth - 50), y: random(50, height - 50), size: random(50, 100), isPatched: false });
  }
}

function drawGameScreen() {
  
  let gameWidth = width - uiWidth; // 計算左側遊戲區的寬度
  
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
  
  // 繪製手部骨架：點與點之間連線 (支援多隻手)
  for (let i = 0; i < hands.length; i++) {
    let hand = hands[i];
    drawHandSkeleton(hand, gameWidth, height);
    
    // 檢查手部是否碰到破洞
    checkCollision(hand, gameWidth, height);
  }
  
  // 繪製破洞
  for (let hole of holes) {
    if (!hole.isPatched) {
      fill(80, 80, 80, 200); // 深灰色代表破洞
      noStroke();
      ellipse(hole.x, hole.y, hole.size);
    }
  }
  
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
  
  // 顯示分數
  textSize(24);
  fill(100);
  text("分數: " + score, uiCenterX, 120);
}

// 檢查碰撞邏輯：判斷食指指尖是否碰到破洞
function checkCollision(hand, gameWidth, gameHeight) {
  // 取得食指指尖 (節點 8)
  let indexFinger = hand.keypoints[8];
  
  // 將食指的攝影機座標轉換到遊戲畫面座標 (與骨架繪製相同邏輯)
  let mappedX = map(indexFinger.x, 0, video.width || 640, 0, gameWidth);
  let mappedY = map(indexFinger.y, 0, video.height || 480, 0, gameHeight);
  let fingerX = gameWidth - mappedX; // 水平翻轉
  let fingerY = mappedY;

  for (let i = 0; i < holes.length; i++) {
    let hole = holes[i];
    if (!hole.isPatched) {
      // 計算手指與破洞中心的距離
      let d = dist(fingerX, fingerY, hole.x, hole.y);
      if (d < hole.size / 2) {
        hole.isPatched = true; // 標記為已補好
        score += 10;           // 加分
        
        // 如果所有洞都被補好了，產生新的一批
        if (holes.every(h => h.isPatched)) {
          setTimeout(spawnHoles, 500); // 延遲半秒產生新洞
        }
      }
    }
  }
}

function drawStartScreen() {
  background(50);
  
  fill(255);
  textAlign(CENTER, CENTER);
  textSize(48);
  text("補牆大師", width / 2, height / 2 - 60);
  
  textSize(24);
  if (isModelReady) {
    fill(100, 255, 100);
    text("模型已載入！點擊畫面開始遊戲", width / 2, height / 2 + 40);
  } else {
    fill(255, 200, 100);
    text("正在載入手部辨識模型，請稍候...", width / 2, height / 2 + 40);
  }
}

function draw() {
  if (gameState === "START") {
    drawStartScreen();
  } else if (gameState === "PLAYING") {
    drawGameScreen();
  }
}

function mousePressed() {
  if (gameState === "START" && isModelReady) {
    gameState = "PLAYING";
    drawingPath = []; // 進入遊戲時清空可能殘留的軌跡
    score = 0;        // 分數歸零
    spawnHoles();     // 產生第一批破洞
  }
}


// 繪製手部骨架 (包含關節點與連線)
function drawHandSkeleton(hand, gameWidth, gameHeight) {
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
  stroke(0, 255, 0); // 螢光綠色連線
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
  fill(255, 0, 0); // 紅色關節點
  for (let i = 0; i < keypoints.length; i++) {
    let p = getMappedPoint(i);
    circle(p.x, p.y, 10);
  }
}

// 監聽視窗大小改變事件，確保永遠保持滿版
function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}
