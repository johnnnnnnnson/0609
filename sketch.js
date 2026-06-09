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

// 左右手自由繪圖狀態追蹤
let handStates = {
  "Left": { points: [], hoverFrames: 0, lastPos: null, cooldown: false, currentPos: null },
  "Right": { points: [], hoverFrames: 0, lastPos: null, cooldown: false, currentPos: null }
};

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
  
  // 決定此關卡的題目難度 (邊數)
  let maxSides = min(3 + floor((level - 1) / 2), 6);
  let leftSides = floor(random(3, maxSides + 1));
  let rightSides = floor(random(3, maxSides + 1));
  
  // 左手任務
  tasks.push({ requiredHand: "Left", targetSides: leftSides, name: getShapeName(leftSides), color: color(0, 255, 255), completed: false });
  // 右手任務
  tasks.push({ requiredHand: "Right", targetSides: rightSides, name: getShapeName(rightSides), color: color(255, 100, 255), completed: false });
}

function getShapeName(sides) {
  const names = { 3: "三角形", 4: "四邊形", 5: "五邊形", 6: "六邊形", 7: "七邊形", 8: "八邊形" };
  return names[sides] || sides + "邊形";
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
  
  // 更新與檢查左右手自由繪製邏輯
  processFreeDrawing(gameWidth, height);
  
  drawFreeDrawing();
  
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
  text("關卡: " + level, uiCenterX, 100);
  
  // 顯示分數
  fill(100);
  text("分數: " + score, uiCenterX, 140);
  
  // 顯示時間
  if (timeLeft <= 10) fill(255, 50, 50); // 剩下 10 秒時變紅色警告
  else fill(50);
  text("時間: " + timeLeft + "s", uiCenterX, 180);

  // 顯示左右手任務
  textSize(20);
  for (let i = 0; i < tasks.length; i++) {
    let t = tasks[i];
    let yPos = 260 + i * 90;
    if (t.completed) {
      fill(150);
      text("✅ 完成", uiCenterX, yPos);
    } else {
      fill(t.color);
      let handStr = t.requiredHand === "Left" ? "左手 (青色)" : "右手 (紫色)";
      text(handStr, uiCenterX, yPos - 15);
      text("畫出 " + t.name, uiCenterX, yPos + 15);
    }
  }

  textSize(16);
  fill(150);
  text("停頓建立頂點，移動畫線\n連回起點以完成圖形\n(依題目自由繪製)", uiCenterX, height - 80);
}

// 獨立處理左右手自由繪圖邏輯
function processFreeDrawing(gameWidth, gameHeight) {
  // 收集畫面上被偵測到的食指座標
  let indexFingers = {};
  for (let i = 0; i < hands.length; i++) {
    let hand = hands[i];
    let pt = hands[i].keypoints[8]; // 節點 8 是食指指尖
    let mappedX = map(pt.x, 0, video.width || 640, 0, gameWidth);
    let mappedY = map(pt.y, 0, video.height || 480, 0, gameHeight);
    indexFingers[hand.handedness] = { x: gameWidth - mappedX, y: mappedY }; // 水平翻轉
  }
  
  let handsToProcess = ["Left", "Right"];
  for (let h of handsToProcess) {
    let state = handStates[h];
    let finger = indexFingers[h];
    
    // 如果該手已完成任務，就不處理繪圖
    let task = tasks.find(t => t.requiredHand === h);
    if (!task || task.completed) {
      state.points = [];
      state.hoverFrames = 0;
      continue;
    }

    if (finger) {
      state.currentPos = finger;
      
      if (!state.lastPos) {
        state.lastPos = { x: finger.x, y: finger.y };
      }
      
      let d = dist(finger.x, finger.y, state.lastPos.x, state.lastPos.y);
      
      if (state.cooldown) {
        // 必須離開上次建立的頂點一段距離，才能繼續建立新點
        if (d > 40) {
          state.cooldown = false;
          state.lastPos = { x: finger.x, y: finger.y };
          state.hoverFrames = 0;
        }
      } else {
        if (d < 20) { // 手指幾乎停頓
          state.hoverFrames++;
          if (state.hoverFrames >= HOVER_THRESHOLD) {
            // 判斷是否要封閉圖形 (距離起點很近，且大於等於 3 個點)
            let closed = false;
            if (state.points.length >= 3) {
              let firstPt = state.points[0];
              if (dist(finger.x, finger.y, firstPt.x, firstPt.y) < 50) {
                closed = true;
              }
            }
            
            if (closed) {
              checkTaskCompletion(h, state.points.length);
              state.points = []; // 畫完後清空重新開始
            } else {
              // 加入新頂點
              state.points.push({ x: finger.x, y: finger.y });
            }
            
            state.cooldown = true;
            state.hoverFrames = 0;
          }
        } else {
          // 手指移動中，重置停頓時間並更新最後位置
          state.hoverFrames = Math.max(0, state.hoverFrames - 2);
          state.lastPos = { x: finger.x, y: finger.y };
        }
      }
    } else {
      state.currentPos = null;
      state.hoverFrames = Math.max(0, state.hoverFrames - 2);
    }
  }
}

function checkTaskCompletion(handType, vertexCount) {
  for (let t of tasks) {
    if (t.requiredHand === handType && !t.completed) {
      // 檢查頂點數量是否符合任務要求
      if (t.targetSides === vertexCount) {
        t.completed = true;
        score += 30 + level * 10; // 答對加分
      }
      // 若畫錯形狀（點數量不對），剛好也會在上個步驟被清空重來
    }
  }
  
  // 檢查是否雙手都已完成
  if (tasks.length > 0 && tasks.every(t => t.completed)) {
    level++;
    timeLeft += 10; // 獎勵時間
    tasks = []; // 暫時清空避免重複觸發
    setTimeout(spawnTasks, 1500); // 1.5秒後產生新關卡
  }
}

function drawFreeDrawing() {
  let handsToProcess = ["Left", "Right"];
  for (let h of handsToProcess) {
    let state = handStates[h];
    let task = tasks.find(t => t.requiredHand === h);
    if (!task || task.completed) continue;
    
    let col = task.color;
    
    if (state.points.length > 0) {
      // 1. 畫已連好的實線
      stroke(col);
      strokeWeight(8);
      noFill();
      beginShape();
      for (let pt of state.points) {
        vertex(pt.x, pt.y);
      }
      endShape();
      
      // 2. 畫動態連線與引導起點
      if (state.currentPos && !state.cooldown) {
        let lastPt = state.points[state.points.length - 1];
        stroke(col.levels[0], col.levels[1], col.levels[2], 150);
        line(lastPt.x, lastPt.y, state.currentPos.x, state.currentPos.y);
        
        // 當可以封閉圖形時，高亮起點
        if (state.points.length >= 3) {
          let firstPt = state.points[0];
          if (dist(state.currentPos.x, state.currentPos.y, firstPt.x, firstPt.y) < 50) {
            fill(255, 255, 0, 200);
            noStroke();
            circle(firstPt.x, firstPt.y, 50);
          }
        }
      }
      
      // 3. 畫頂點
      noStroke();
      fill(col);
      for (let pt of state.points) {
        circle(pt.x, pt.y, 24);
      }
    }
    
    // 4. 畫停頓進度條 (環狀)
    if (state.hoverFrames > 0 && state.lastPos && !state.cooldown) {
      stroke(255);
      strokeWeight(6);
      noFill();
      let progressAngle = map(state.hoverFrames, 0, HOVER_THRESHOLD, 0, TWO_PI);
      arc(state.lastPos.x, state.lastPos.y, 70, 70, -HALF_PI, -HALF_PI + progressAngle);
    }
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
