<?php
header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
  http_response_code(204);
  exit;
}

$dbFile = __DIR__ . '/game.sqlite';
$pdo = new PDO('sqlite:' . $dbFile);
$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
$pdo->exec("CREATE TABLE IF NOT EXISTS games (
  code TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
)");

$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
  $code = isset($_GET['code']) ? strtoupper($_GET['code']) : 'DOLPHIN';
  $stmt = $pdo->prepare("SELECT data FROM games WHERE code = ?");
  $stmt->execute([$code]);
  $row = $stmt->fetch();
  if ($row) {
    echo $row['data'];
  } else {
    echo json_encode([
      'teams' => [],
      'activeTeam' => null,
      'config' => null,
      'gameStarted' => false,
      'winner' => null,
      'gameCode' => $code,
    ]);
  }
  exit;
}

if ($method === 'POST') {
  $input = file_get_contents('php://input');
  $data = json_decode($input, true);
  if ($data === null) {
    http_response_code(400);
    echo json_encode(['error' => 'bad json']);
    exit;
  }
  $code = isset($data['gameCode']) ? strtoupper($data['gameCode']) : 'DOLPHIN';
  $stmt = $pdo->prepare("INSERT INTO games (code, data, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(code) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at");
  $stmt->execute([$code, $input, time()]);
  echo json_encode(['ok' => true, 'code' => $code]);
  exit;
}

http_response_code(405);
echo json_encode(['error' => 'method not allowed']);