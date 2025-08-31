const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const { login, hashPassword, checkAdmin } = require('../auth');
const { dbQuery, dbInsert, dbUpdate, dbDelete } = require('../db');
const { authenticateToken } = require('../auth');

// 用户登录
router.post('/login', [
  body('username').notEmpty().withMessage('用户名不能为空'),
  body('password').notEmpty().withMessage('密码不能为空')
], async (req, res) => {
  try {
    // 验证请求数据
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array()
      });
    }
    
    const { username, password } = req.body;
    const ipAddress = req.ip;
    const userAgent = req.get('User-Agent');
    
    // 执行登录
    const result = await login(username, password, ipAddress, userAgent);
    
    if (result.success) {
      res.json(result);
    } else {
      res.status(401).json(result);
    }
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '登录失败',
      error: error.message
    });
  }
});

// 获取当前用户信息
router.get('/me', authenticateToken, async (req, res) => {
  try {
    const users = await dbQuery(
      'SELECT id, username, fullname, role FROM users WHERE id = ?',
      [req.user.id]
    );
    
    if (users.length === 0) {
      return res.status(404).json({
        success: false,
        message: '用户不存在'
      });
    }
    
    res.json({
      success: true,
      data: users[0]
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '获取用户信息失败',
      error: error.message
    });
  }
});

// 获取所有用户（仅管理员）
router.get('/users', authenticateToken, checkAdmin, async (req, res) => {
  try {
    const users = await dbQuery('SELECT id, username, fullname, role, created_at FROM users');
    
    res.json({
      success: true,
      data: users
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '获取用户列表失败',
      error: error.message
    });
  }
});

// 创建新用户（仅管理员）
router.post('/users', [
  body('username').notEmpty().withMessage('用户名不能为空'),
  body('password').notEmpty().withMessage('密码不能为空').isLength({ min: 6 }).withMessage('密码长度不能少于6位'),
  body('fullname').notEmpty().withMessage('姓名不能为空'),
  body('role').isIn(['admin', 'editor', 'viewer']).withMessage('无效的角色')
], authenticateToken, checkAdmin, async (req, res) => {
  try {
    // 验证请求数据
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array()
      });
    }
    
    const { username, password, fullname, role } = req.body;
    
    // 检查用户名是否已存在
    const existingUsers = await dbQuery(
      'SELECT id FROM users WHERE username = ?',
      [username]
    );
    
    if (existingUsers.length > 0) {
      return res.status(400).json({
        success: false,
        message: '用户名已存在'
      });
    }
    
    // 加密密码
    const hashedPassword = await hashPassword(password);
    
    // 创建用户
    const userId = await dbInsert(
      'INSERT INTO users (username, password, fullname, role) VALUES (?, ?, ?, ?)',
      [username, hashedPassword, fullname, role]
    );
    
    // 记录日志
    await dbInsert(
      'INSERT INTO logs (user_id, action, details) VALUES (?, ?, ?)',
      [req.user.id, '创建用户', `创建了用户 ${username}，角色为 ${role}`]
    );
    
    res.status(201).json({
      success: true,
      message: '用户创建成功',
      data: { id: userId, username, fullname, role }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '创建用户失败',
      error: error.message
    });
  }
});

// 更新用户权限（仅管理员）
router.put('/users/:id', [
  body('role').isIn(['admin', 'editor', 'viewer']).withMessage('无效的角色')
], authenticateToken, checkAdmin, async (req, res) => {
  try {
    // 验证请求数据
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: errors.array()
      });
    }
    
    const userId = req.params.id;
    const { role } = req.body;
    
    // 不能修改自己的角色为非管理员
    if (userId == req.user.id && role !== 'admin') {
      return res.status(400).json({
        success: false,
        message: '不能将自己的角色修改为非管理员'
      });
    }
    
    // 检查用户是否存在
    const existingUsers = await dbQuery(
      'SELECT username FROM users WHERE id = ?',
      [userId]
    );
    
    if (existingUsers.length === 0) {
      return res.status(404).json({
        success: false,
        message: '用户不存在'
      });
    }
    
    const username = existingUsers[0].username;
    
    // 更新用户角色
    await dbUpdate(
      'UPDATE users SET role = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [role, userId]
    );
    
    // 记录日志
    await dbInsert(
      'INSERT INTO logs (user_id, action, details) VALUES (?, ?, ?)',
      [req.user.id, '更新用户权限', `将用户 ${username} 的角色修改为 ${role}`]
    );
    
    res.json({
      success: true,
      message: '用户权限更新成功'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '更新用户权限失败',
      error: error.message
    });
  }
});

// 删除用户（仅管理员）
router.delete('/users/:id', authenticateToken, checkAdmin, async (req, res) => {
  try {
    const userId = req.params.id;
    
    // 不能删除自己
    if (userId == req.user.id) {
      return res.status(400).json({
        success: false,
        message: '不能删除自己的账号'
      });
    }
    
    // 检查用户是否存在
    const existingUsers = await dbQuery(
      'SELECT username FROM users WHERE id = ?',
      [userId]
    );
    
    if (existingUsers.length === 0) {
      return res.status(404).json({
        success: false,
        message: '用户不存在'
      });
    }
    
    const username = existingUsers[0].username;
    
    // 删除用户
    await dbDelete(
      'DELETE FROM users WHERE id = ?',
      [userId]
    );
    
    // 记录日志
    await dbInsert(
      'INSERT INTO logs (user_id, action, details) VALUES (?, ?, ?)',
      [req.user.id, '删除用户', `删除了用户 ${username}`]
    );
    
    res.json({
      success: true,
      message: '用户删除成功'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '删除用户失败',
      error: error.message
    });
  }
});

// 登出
router.post('/logout', authenticateToken, async (req, res) => {
  try {
    // 记录登出日志
    await dbInsert(
      'INSERT INTO logs (user_id, action, details, ip_address, user_agent) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, '登出', `用户 ${req.user.username} 退出系统`, req.ip, req.get('User-Agent')]
    );
    
    res.json({
      success: true,
      message: '成功登出'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '登出过程中发生错误',
      error: error.message
    });
  }
});

module.exports = router;
    