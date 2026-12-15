-- eff1gy live link for mgba 0.10+. tools > scripting > file > load script, then pick tools > edit boxes live in eff1gy
local PORT = 48232
local RAM = { { 0x02000000, 0x02040000 }, { 0x03000000, 0x03008000 } }

local server
local clients = {}

local function allowed(a, n)
  for _, r in ipairs(RAM) do
    if a >= r[1] and a + n <= r[2] then return true end
  end
  return false
end

local function sendAll(sock, s)
  local i = 1
  while i <= #s do
    local last = sock:send(s, i, #s)
    if not last then return end
    i = last + 1
  end
end

local function ok(c, data)
  sendAll(c.sock, "OK " .. #data .. "\n" .. data)
end

local function err(c, msg)
  sendAll(c.sock, "ERR " .. msg .. "\n")
end

local function run(c, line, body)
  if not emu then return err(c, "no game loaded in mGBA") end
  local cmd, a, n = line:match("^(%u+)%s*(%x*)%s*(%d*)$")
  local at, len = tonumber(a ~= "" and a or "0", 16), tonumber(n ~= "" and n or "0")
  if cmd == "HELLO" then
    return ok(c, string.format('{"app":"eff1gy-mgba","v":1,"code":"%s","title":"%s"}', (emu:getGameCode():gsub('[^%w%-]', '')), (emu:getGameTitle():gsub('[^%w %-]', ''))))
  end
  if not allowed(at, len) then return err(c, "that address isn't in the game's ram") end
  if cmd == "READ" then return ok(c, emu:readRange(at, len)) end
  if cmd == "SWAP" then
    if at % 4 ~= 0 or len % 4 ~= 0 then return err(c, "unaligned write") end
    if emu:readRange(at, len) ~= body:sub(1, len) then return err(c, "moved") end
    local new = body:sub(len + 1, 2 * len)
    for i = 0, len - 4, 4 do emu:write32(at + i, (string.unpack("<I4", new, i + 1))) end
    if emu:readRange(at, len) ~= new then return err(c, "the write didn't stick") end
    return ok(c, "")
  end
  err(c, "unknown request")
end

local function drop(c)
  clients[c.id] = nil
  c.sock:close()
end

local function pump(c)
  while true do
    local p, e = c.sock:receive(65536)
    if not p then
      if e ~= socket.ERRORS.AGAIN then drop(c) end
      break
    end
    c.buf = c.buf .. p
  end
  local nl = c.buf:find("\n", 1, true)
  if not nl or c.done then return end
  local line = c.buf:sub(1, nl - 1)
  local need = line:match("^SWAP") and 2 * tonumber(line:match("(%d+)$") or "0") or 0
  if #c.buf - nl < need then return end
  c.done = true
  run(c, line, c.buf:sub(nl + 1, nl + need))
end

local nextId = 1
local function accept()
  local sock = server:accept()
  if not sock then return end
  local c = { id = nextId, sock = sock, buf = "" }
  nextId = nextId + 1
  clients[c.id] = c
  sock:add("received", function() pump(c) end)
  sock:add("error", function() drop(c) end)
end

local s, e = socket.bind("127.0.0.1", PORT)
if not s then
  console:error("Eff1gy: couldn't open port " .. PORT .. " (" .. tostring(e) .. "). Is the script already loaded?")
  return
end
local _, le = s:listen()
if le then
  console:error("Eff1gy: couldn't listen (" .. tostring(le) .. ")")
  return
end
server = s
server:add("received", accept)
console:log("Eff1gy is connected. Open this game's save in Eff1gy and pick Tools > Edit Boxes Live in the Game.")
