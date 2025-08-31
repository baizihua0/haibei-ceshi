require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const morgan = require('morgan');

// 导入路由
const authRoutes = require('./routes/auth');
const contractRoutes = require('./routes/contracts');
const labelRoutes = require('./routes/labels');
const stickerRoutes = require('./routes/stickers');
const tagRoutes = require('./routes/tags');
const cuttingRoutes = require('./routes/cuttings');
const sewingRoutes = require('./routes/sewings');
const handworkRoutes = require('./routes/handworks');
const logRoutes = require('./routes/logs');

// 创建Express应用
const app = express();
const PORT = process.env.PORT || 3000;

// 中间件
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(morgan('dev')); // 日志中间件

// 静态文件服务
app.use(express.static(path.join(__dirname, '../public')));

// API路由
app.use('/api/auth', authRoutes);
app.use('/api/contracts', contractRoutes);
app.use('/api/labels', labelRoutes);
app.use('/api/stickers', stickerRoutes);
app.use('/api/tags', tagRoutes);
app.use('/api/cuttings', cuttingRoutes);
app.use('/api/sewings', sewingRoutes);
app.use('/api/handworks', handworkRoutes);
app.use('/api/logs', logRoutes);

// 前端页面路由
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// 错误处理中间件
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({
    success: false,
    message: '服务器内部错误',
    error: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

// 启动服务器
app.listen(PORT, () => {
  console.log(`服务器运行在 http://localhost:${PORT}`);
  console.log(`环境: ${process.env.NODE_ENV || 'development'}`);
});

module.exports = app;
    