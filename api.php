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

function readState($pdo, $code) {
  $stmt = $pdo->prepare("SELECT data FROM games WHERE code = ?");
  $stmt->execute([$code]);
  $row = $stmt->fetch();
  return $row ? json_decode($row['data'], true) : null;
}

function writeState($pdo, $code, $data) {
  $stmt = $pdo->prepare("INSERT INTO games (code, data, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(code) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at");
  $stmt->execute([$code, json_encode($data), time()]);
}

$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
  $code = isset($_GET['code']) ? strtoupper($_GET['code']) : 'DOLPHIN';
  $state = readState($pdo, $code);
  if ($state) {
    echo json_encode($state);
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
  $action = isset($_GET['action']) ? $_GET['action'] : 'save';
  $code = isset($data['gameCode']) ? strtoupper($data['gameCode']) : 'DOLPHIN';

  $pdo->exec("BEGIN IMMEDIATE");
  try {
    if ($action === 'progress') {
      $state = readState($pdo, $code);
      if (!$state) $state = ['teams' => [], 'activeTeam' => null, 'config' => null, 'gameStarted' => false, 'winner' => null, 'gameCode' => $code];
      $teamName = isset($data['team']) ? $data['team'] : null;
      foreach ($state['teams'] as &$t) {
        if ($t['name'] === $teamName) {
          $t['index'] = isset($data['index']) ? intval($data['index']) : $t['index'];
          $t['completed'] = isset($data['completed']) ? boolval($data['completed']) : $t['completed'];
        }
      }
      unset($t);
      if (!empty($data['winner']) && empty($state['winner'])) {
        $state['winner'] = $data['winner'];
      }
      $state['activeTeam'] = null;
      writeState($pdo, $code, $state);
    } else {
      $incoming = $data;
      $existing = readState($pdo, $code);
      if ($existing && !empty($existing['teams'])) {
        $byName = [];
        foreach ($existing['teams'] as $t) $byName[$t['name']] = $t;
        foreach ($incoming['teams'] as &$t) {
          if (isset($byName[$t['name']])) {
            $t['index'] = $byName[$t['name']]['index'];
            $t['completed'] = $byName[$t['name']]['completed'];
          }
        }
        unset($t);
        if (empty($incoming['winner']) && !empty($existing['winner'])) {
          $incoming['winner'] = $existing['winner'];
        }
      }
      $incoming['activeTeam'] = null;
      $incoming['gameCode'] = $code;
      writeState($pdo, $code, $incoming);
    }
    $pdo->exec("COMMIT");
    echo json_encode(['ok' => true, 'code' => $code]);
  } catch (Exception $e) {
    $pdo->exec("ROLLBACK");
    http_response_code(500);
    echo json_encode(['error' => $e->getMessage()]);
  }
  exit;
}

http_response_code(405);
echo json_encode(['error' => 'method not allowed']);