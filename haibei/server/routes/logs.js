const express = require('express');
const router = express.Router();
const { dbQuery } = require('../db');
const { authenticateToken, checkAdmin } = require('../auth');

// 获取操作日志
router.get('/', authenticateToken, checkAdmin, async (req, res) => {
  try {
    const { 
      user_id,
      action,
      start_date,
      end_date,
      limit = 50, 
      offset = 0 
    } = req.query;
    
    let query = `
      SELECT l.*, 
             u.username,
             u.fullname
      FROM logs l
      LEFT JOIN users u ON l.user_id = u.id
      WHERE 1 = 1
    `;
    
    const params = [];
    
    // 按用户筛选
    if (user_id) {
      query += ` AND l.user_id = ?`;
      params.push(user_id);
    }
    
    // 按操作类型筛选
    if (action) {
      query += ` AND l.action LIKE ?`;
      params.push(`%${action}%`);
    }
    
    // 按日期范围筛选
    if (start_date) {
      query += ` AND l.created_at >= ?`;
      params.push(start_date);
    }
    
    if (end_date) {
      query += ` AND l.created_at <= ?`;
      params.push(end_date);
    }
    
    query += ` ORDER BY l.created_at DESC`;
    
    query += ` LIMIT ? OFFSET ?`;
    params.push(parseInt(limit), parseInt(offset));
    
    const logs = await dbQuery(query, params);
    
    // 获取总数（用于分页）
    let countQuery = `
      SELECT COUNT(*) as total 
      FROM logs l
      WHERE 1 = 1
    `;
    
    const countParams = [];
    
    if (user_id) {
      countQuery += ` AND l.user_id = ?`;
      countParams.push(user_id);
    }
    
    if (action) {
      countQuery += ` AND l.action LIKE ?`;
      countParams.push(`%${action}%`);
    }
    
    if (start_date) {
      countQuery += ` AND l.created_at >= ?`;
      countParams.push(start_date);
    }
    
    if (end_date) {
      countQuery += ` AND l.created_at <= ?`;
      countParams.push(end_date);
    }
    
    const countResult = await dbQuery(countQuery, countParams);
    const total = countResult[0].total;
    
    res.json({
      success: true,
      data: logs,
      pagination: {
        total,
        limit: parseInt(limit),
        offset: parseInt(offset),
        pages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: '获取日志列表失败',
      error: error.message
    });
  }
});

module.exports = router;
    