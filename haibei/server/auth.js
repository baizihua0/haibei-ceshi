const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const { dbQuery, dbInsert } = require('./db');

// 生成JWT令牌
function generateToken(user) {
  return jwt.sign(
    { 
      id: user.id, 
      username: user.username, 
      role: user.role 
    },
    process.env.JWT_SECRET || 'your-secret-key',
    { expiresIn: '8h' }
  );
}

// 验证密码
async function verifyPassword(plainPassword, hashedPassword) {
  return await bcrypt.compare(plainPassword, hashedPassword);
}

// 加密密码
async function hashPassword(password) {
  const saltRounds = 10;
  return await bcrypt.hash(password, saltRounds);
}

// 验证JWT令牌的中间件
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN
  
  if (!token) {
    return res.status(401).json({ 
      success: false, 
      message: '访问被拒绝，未提供令牌' 
    });
  }
  
  try {
    const verified = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');
    req.user = verified;
    next();
  } catch (error) {
    res.status(403).json({ 
      success: false, 
      message: '无效的令牌' 
    });
  }
}

// 检查管理员权限的中间件
function checkAdmin(req, res, next) {
  if (req.user && req.user.role === 'admin') {
    next();
  } else {
    res.status(403).json({ 
      success: false, 
      message: '没有足够的权限执行此操作' 
    });
  }
}

// 检查编辑权限的中间件（管理员或编辑）
function checkEditor(req, res, next) {
  if (req.user && (req.user.role === 'admin' || req.user.role === 'editor')) {
    next();
  } else {
    res.status(403).json({ 
      success: false, 
      message: '没有足够的权限执行此操作' 
    });
  }
}

// 用户登录
async function login(username, password, ipAddress, userAgent) {
  try {
    // 查找用户
    const users = await dbQuery('SELECT * FROM users WHERE username = ?', [username]);
    if (users.length === 0) {
      return { success: false, message: '用户名或密码不正确' };
    }
    
    const user = users[0];
    
    // 验证密码
    const isPasswordValid = await verifyPassword(password, user.password);
    if (!isPasswordValid) {
      // 记录失败的登录尝试
      await dbInsert(
        'INSERT INTO logs (user_id, action, details, ip_address, user_agent) VALUES (?, ?, ?, ?, ?)',
        [null, '登录失败', `用户 ${username} 登录失败`, ipAddress, userAgent]
      );
      return { success: false, message: '用户名或密码不正确' };
    }
    
    // 生成令牌
    const token = generateToken(user);
    
    // 记录成功的登录
    await dbInsert(
      'INSERT INTO logs (user_id, action, details, ip_address, user_agent) VALUES (?, ?, ?, ?, ?)',
      [user.id, '登录成功', `用户 ${username} 登录系统`, ipAddress, userAgent]
    );
    
    return {
      success: true,
      token,
      user: {
        id: user.id,
        username: user.username,
        fullname: user.fullname,
        role: user.role
      }
    };
  } catch (error) {
    console.error('登录错误:', error);
    return { success: false, message: '登录过程中发生错误' };
  }
}

module.exports = {
  generateToken,
  verifyPassword,
  hashPassword,
  authenticateToken,
  checkAdmin,
  checkEditor,
  login
};
    