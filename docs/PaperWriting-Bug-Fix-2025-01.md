# 论文写作模块 Bug 修复记录

> 修复日期：2025-01-22

## 问题概述

用户反馈论文写作模块存在两个问题：
1. **格式/结构不对** - 生成内容没有按写作公式的结构输出
2. **引用来源不显示** - 生成完成后没有显示引用的 chunk 文档

---

## Bug 1: 占位符替换不完整

### 问题现象

生成的提示词中，`{topic}` 等占位符只有第一次出现被替换，后续出现的占位符保持原样。

例如，提示词模板中：
```
请根据知识库内容，为课题"{topic}"撰写...

研究信息：
- 论文题目：{topic}
- 核心技术：{coreTech}
```

实际发送给 LLM 的内容变成：
```
请根据知识库内容，为课题"磁控溅射薄膜沉积"撰写...

研究信息：
- 论文题目：{topic}    ← 未被替换！
- 核心技术：ICP刻蚀
```

### 根因分析

JavaScript 的 `String.replace()` 方法**只替换第一次匹配**：

```javascript
// 错误写法
const result = template.replace('{topic}', value);
// 只替换第一个 {topic}
```

### 解决方案

使用 `String.replaceAll()` 替换所有匹配项：

```typescript
// 修复前 (frontend/components/PaperWriting.tsx:394-398)
const generationPrompt = selectedSection.prompt
  .replace('{topic}', topic || '')
  .replace('{coreTech}', coreTech || '未指定')
  .replace('{researchMethod}', researchMethod || '未指定')
  .replace('{simSoftware}', simSoftware || '未指定');

// 修复后
const generationPrompt = selectedSection.prompt
  .replaceAll('{topic}', topic || '')
  .replaceAll('{coreTech}', coreTech || '未指定')
  .replaceAll('{researchMethod}', researchMethod || '未指定')
  .replaceAll('{simSoftware}', simSoftware || '未指定');
```

### 技术要点

| 方法 | 行为 | 兼容性 |
|------|------|--------|
| `replace(str, new)` | 只替换第一个匹配 | ES1 |
| `replace(/str/g, new)` | 替换所有匹配（正则） | ES1 |
| `replaceAll(str, new)` | 替换所有匹配 | ES2021 |

> 注意：`replaceAll()` 需要 ES2021+ 环境，现代浏览器和 Node.js 15+ 均支持。

---

## Bug 2: 引用来源不显示

### 问题现象

生成内容完成后，底部没有显示"📚 引用来源 [N个]"按钮，无法查看检索到的相关文档。

### 根因分析

后端 `kb_chat.py` 的逻辑是：**只有检索到文档时才返回 sources**

```python
# backend/chat/kb_chat.py (line 624)
if request.return_source and documents:
    yield json.dumps({"type": "sources", "data": sources})
```

如果 `documents` 为空（向量检索没有匹配到足够相关的内容），则不会返回 sources 数据。

导致检索失败的原因：

1. **检索 query 过于简短** - 只包含用户输入的题目和技术，缺乏领域关键词
2. **相似度阈值过高** - `score_threshold: 0.3` 过滤掉了相关但分数略低的文档

### 解决方案

#### 优化 1：添加小节关键词

根据当前选择的绪论小节，自动添加相关领域关键词：

```typescript
// 修复前
const searchQuery = [topic, coreTech, researchMethod, simSoftware]
  .filter(Boolean)
  .join(' ');

// 修复后
const sectionKeywords: Record<string, string> = {
  'application-background': '应用背景 产业需求 技术发展',
  'tech-principle': '技术原理 分类 工作方式',
  'working-mechanism': '工作原理 物理机制 结构',
  'research-status': '研究现状 文献综述 研究进展',
  'content-arrangement': '研究内容 章节安排 创新点'
};

const searchQuery = [
  topic,
  coreTech,
  sectionKeywords[selectedSection.id] || ''
].filter(Boolean).join(' ');
```

#### 优化 2：降低相似度阈值

```typescript
// 修复前
score_threshold: 0.3,

// 修复后
score_threshold: 0.2,  // 降低阈值以获取更多相关文档
```

### 设计思考

| 参数 | 作用 | 权衡 |
|------|------|------|
| `score_threshold` | 过滤低相关文档 | 太高→漏召回，太低→噪音多 |
| `top_k` | 返回文档数量 | 太多→上下文过长，太少→信息不足 |
| 检索 query | 向量匹配依据 | 太短→语义模糊，太长→稀释重点 |

最终选择 `score_threshold: 0.2` + 小节关键词的组合，在召回率和精确度之间取得平衡。

---

## 修复文件清单

| 文件 | 修改行 | 修改内容 |
|------|--------|----------|
| `frontend/components/PaperWriting.tsx` | 388-402 | 添加 `sectionKeywords` 映射，优化检索 query |
| `frontend/components/PaperWriting.tsx` | 405-410 | `replace()` → `replaceAll()` |
| `frontend/components/PaperWriting.tsx` | 424 | `score_threshold: 0.3` → `0.2` |

---

## 验证方法

1. 启动前端开发服务器：`cd frontend && npm run dev`
2. 打开论文写作模块
3. 选择知识库，填写研究信息（如"磁控溅射薄膜沉积"）
4. 点击生成各小节，验证：
   - [ ] 生成内容中所有占位符都被正确替换
   - [ ] 生成内容按写作公式结构输出
   - [ ] 底部显示"📚 引用来源 [N个]"按钮
   - [ ] 展开后显示 chunk_text、filename、score

---

## 经验总结

1. **JavaScript 字符串替换陷阱**：`replace()` 只替换第一个匹配，需要用 `replaceAll()` 或正则 `/g` 标志
2. **RAG 检索调优**：检索效果差时，优先检查 query 构造和阈值设置
3. **前后端联调**：当前端不显示数据时，先确认后端是否返回了数据（检查 Network 请求）
