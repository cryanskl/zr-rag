import { ChevronDown, Send, Bot, Sparkles, Loader2, Settings, FileText, BookOpen } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { config } from '../src/config';

interface SourceDocument {
  chunk_text: string;
  filename: string;
  score: number;
  retrieval_score?: number;
  rerank_score?: number;
  metadata: Record<string, any>;
}

interface KnowledgeBase {
  collection_id: string;
  display_name: string;
  collection_name?: string;
  created_at: string;
}

interface LLMConfig {
  api_url: string;
  api_key: string;
  model_name: string;
  temperature: number;
  max_tokens: number;
}

interface ModelOption {
  name: string;
  display: string;
  provider: string;
}

interface PromptSection {
  id: string;
  title: string;
  prompt: string;
}

interface PaperWritingProps {
  isV2?: boolean;
}

// 系统提示词：设置AI教授身份
const SYSTEM_PROMPT = `你是一位在等离子体物理与薄膜沉积领域拥有二十年研究经验的资深教授。你精通等离子体刻蚀、CVD/ALD沉积、容性耦合等离子体（CCP）等技术的理论与实践。

写作风格要求：
- 语言学术化、严谨专业
- 论证逻辑清晰、层次分明
- 引用研究成果时注重准确性
- 善于使用专业术语和规范表述
- 内容结构完整，符合学术论文规范`;

// Prompt sections for introduction (绪论) - 5小节版模板
const promptSections: PromptSection[] = [
  {
    id: 'application-background',
    title: '1.1 技术应用背景',
    prompt: `请根据知识库内容，为课题"{topic}"撰写【1.1 技术应用背景】部分（约400-600字）。

研究信息：
- 论文题目：{topic}
- 核心技术：{coreTech}
- 研究方法：{researchMethod}
- 仿真软件：{simSoftware}

写作公式（三步递进法）：

第一步：宏观产业背景
├── 从产业发展趋势入手（如半导体、集成电路、新能源等）
├── 阐述该产业对核心技术的需求
└── 说明技术发展的必要性和紧迫性

第二步：技术分类与对比
├── 介绍该领域主要技术路线
├── 对比各技术的优缺点
└── 说明不同技术的适用场景

第三步：聚焦本文研究的技术/设备
├── 引出本文研究的具体技术
├── 说明选择该技术的原因
└── 点明研究该技术的意义

开篇句式参考：
"随着[产业领域]的快速发展，对[核心技术]的需求日益增长。[技术名称]作为[上位概念]的重要组成部分，在[应用领域]中发挥着不可替代的作用。"

写作要求：
- 语言学术化，逻辑清晰
- 从宏观到微观层层递进
- 自然引出本文的研究对象`
  },
  {
    id: 'tech-principle',
    title: '1.2 技术原理与分类',
    prompt: `请根据知识库内容，为课题"{topic}"撰写【1.2 技术原理与分类】部分（约500-800字）。

研究信息：
- 论文题目：{topic}
- 核心技术：{coreTech}
- 研究方法：{researchMethod}
- 仿真软件：{simSoftware}

写作公式（分类-对比法）：

第一步：技术分类概述
├── 按原理分类（如物理方法/化学方法）
├── 按结构分类（如平板型/圆柱型）
└── 按应用分类（如沉积/刻蚀/表面处理）

第二步：各类技术原理与特点
├── 逐一介绍各类技术的工作原理
├── 说明每种技术的核心特征
└── 列举典型应用场景

第三步：优缺点对比
├── 对比各类技术的优势
├── 分析各类技术的局限性
└── 可采用表格形式进行对比

第四步：聚焦本文研究对象
├── 说明本文选择的技术类型
├── 阐述选择该类型的原因
└── 为后续详细介绍做铺垫

技术定义参考模板：
"[技术名称]是[上位概念]的一种[特殊方式/重要类型]，按照[分类依据]可分为[类型A]、[类型B]和[类型C]等。"

写作要求：
- 分类清晰，逻辑严谨
- 专业术语使用规范
- 对比分析客观公正`
  },
  {
    id: 'working-mechanism',
    title: '1.3 工作原理与物理机制',
    prompt: `请根据知识库内容，为课题"{topic}"撰写【1.3 工作原理与物理机制】部分（约400-600字）。

研究信息：
- 论文题目：{topic}
- 核心技术：{coreTech}
- 研究方法：{researchMethod}
- 仿真软件：{simSoftware}

写作公式：

第一步：设备/系统结构描述
├── 描述研究对象的基本结构
├── 说明关键组件及其功能
└── 可配图说明结构布局

第二步：物理过程分析
├── 阐述主要物理/化学过程
├── 描述能量转换或物质传输机制
├── 说明各过程之间的相互作用
└── 解释宏观现象背后的微观机理

第三步：关键参数与机理
├── 识别影响性能的关键参数
├── 解释参数影响的物理机理
├── 说明参数之间的耦合关系
└── 为后续数值模拟提供理论基础

物理过程描述模板：
"在[设备/系统]中，[能量/物质]通过[传输方式]从[源]传递到[目标]。这一过程涉及[物理过程1]、[物理过程2]等多个物理机制的耦合作用。"

写作要求：
- 物理描述准确，机理解释清晰
- 注重理论深度，体现学术性
- 为后续研究方法章节奠定基础`
  },
  {
    id: 'research-status',
    title: '1.4 国内外研究现状',
    prompt: `请根据知识库内容，为课题"{topic}"撰写【1.4 国内外研究现状】部分（约800-1200字）。

研究信息：
- 论文题目：{topic}
- 核心技术：{coreTech}
- 研究方法：{researchMethod}
- 仿真软件：{simSoftware}

写作公式（时间线+方法分类法）：

第一步：研究领域重要性
├── 说明该研究方向的学术价值
├── 阐述其工程应用价值
└── 点明研究的必要性

第二步：按时间顺序综述实验研究
├── 早期实验研究（奠基性工作）
├── 中期发展（方法改进与拓展）
├── 近期进展（最新成果）
└── 重点介绍代表性成果

第三步：按时间顺序综述数值模拟研究
├── 模型发展历程（从简单到复杂）
├── 仿真方法的演进
├── 计算精度的提升
└── 与实验验证的结合

第四步：指出现有不足
├── 总结现有研究的局限性
├── 分析尚未解决的问题
├── 指出研究空白
└── 引出本文研究的切入点

研究进展写作模板：
"关于[研究主题]的探究，[年份]年[作者]等首次采用[方法]研究了[对象]，发现了[结论]。此后，[作者]等在此基础上[改进/拓展]，[成果描述]。近年来，[作者]等利用[新方法]进一步[研究内容]，但其研究尚未考虑[不足之处]。"

研究不足总结模板：
"综上所述，现有研究在[方面1]取得了显著进展，但在以下方面仍存在不足：（1）[不足1]；（2）[不足2]；（3）[不足3]。这为本文的研究提供了切入点。"

写作要求：
- 文献综述全面，时间脉络清晰
- 分析客观，评价中肯
- 不足之处与本文研究形成呼应`
  },
  {
    id: 'content-arrangement',
    title: '1.5 研究内容与章节安排',
    prompt: `请根据知识库内容，为课题"{topic}"撰写【1.5 研究内容与章节安排】部分（约400-600字）。

研究信息：
- 论文题目：{topic}
- 核心技术：{coreTech}
- 研究方法：{researchMethod}
- 仿真软件：{simSoftware}

写作公式：

第一步：研究目标概述
├── 明确本文的总体研究目标
├── 说明研究的主要任务
└── 点明预期达到的效果

第二步：创新点描述
├── 列举2-3条创新点
├── 每条创新点简明扼要
└── 突出本文的学术贡献

第三步：各章内容逐一简述
├── 第一章：绪论内容概述
├── 第二章：理论模型与方法（模型-算法-边界条件）
├── 第三章：研究内容A（方法-对象-参数）
├── 第四章：研究内容B（方法-对象-参数）
└── 第五章：总结与展望

创新点陈述模板：
"本文的主要创新点如下：
（1）针对[问题]，建立了[模型/方法]，实现了[效果]。
（2）系统研究了[参数]对[物理量]的影响规律，揭示了[机理]。
（3）提出了[优化方案]，为[应用]提供了理论指导。"

章节安排模板：
"本文共分为五章，具体安排如下：
第一章为绪论，介绍了[技术]的应用背景、原理分类和工作机制，综述了国内外研究现状，提出了本文的研究内容。
第二章建立了[模型名称]，介绍了[数值方法]和[边界条件设定]。
第三章针对[研究对象A]，采用[方法]研究了[参数]对[结果]的影响。
第四章针对[研究对象B]，分析了[变量]的影响规律，提出了[优化建议]。
第五章对全文进行总结，并展望了未来研究方向。"

写作要求：
- 创新点精炼有力
- 章节安排逻辑清晰
- 与前文研究现状形成呼应`
  }
];

export function PaperWriting({ isV2 = false }: PaperWritingProps) {
  // 结构化输入字段
  const [topic, setTopic] = useState('');           // 论文题目
  const [coreTech, setCoreTech] = useState('');     // 核心技术
  const [researchMethod, setResearchMethod] = useState(''); // 研究方法
  const [simSoftware, setSimSoftware] = useState(''); // 仿真软件
  // 按小节ID存储生成内容和源文档
  const [generatedContentBySection, setGeneratedContentBySection] = useState<Record<string, string>>({});
  const [sourcesBySection, setSourcesBySection] = useState<Record<string, SourceDocument[]>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [selectedKB, setSelectedKB] = useState<KnowledgeBase | null>(null);
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBase[]>([]);
  const [selectedSection, setSelectedSection] = useState<PromptSection>(promptSections[0]);
  const [expandedCitation, setExpandedCitation] = useState(false);

  // 计算当前小节的内容
  const generatedContent = generatedContentBySection[selectedSection.id] || '';
  const sources = sourcesBySection[selectedSection.id] || [];
  const [showSettings, setShowSettings] = useState(false);
  const [llmConfig, setLLMConfig] = useState<LLMConfig>({
    api_url: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    api_key: '',
    model_name: 'qwen3-max',
    temperature: 0.7,
    max_tokens: 4000
  });
  const [availableModels, setAvailableModels] = useState<ModelOption[]>([]);
  const contentEndRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Load knowledge bases and default config
  useEffect(() => {
    const fetchData = async () => {
      try {
        // Load knowledge base list
        const kbResponse = await fetch(`${config.milvusApiUrl}/knowledge_base/list`);
        const kbResult = await kbResponse.json();

        if (kbResult.status === 'success' && kbResult.knowledge_bases.length > 0) {
          // Filter knowledge bases based on version
          const filteredKBs = kbResult.knowledge_bases.filter((kb: any) => {
            const displayName = kb.display_name || kb.collection_name || '';
            const isV2KB = displayName.endsWith('_v2');
            return isV2 ? isV2KB : !isV2KB;
          });

          // V2 mode: remove _v2 suffix from display name
          const processedKBs = filteredKBs.map((kb: any) => {
            if (isV2 && kb.display_name.endsWith('_v2')) {
              return {
                ...kb,
                display_name: kb.display_name.slice(0, -3)
              };
            }
            return kb;
          });

          setKnowledgeBases(processedKBs);
          if (processedKBs.length > 0) {
            setSelectedKB(processedKBs[0]);
          }
        }

        // Load default LLM config
        const configResponse = await fetch(`${config.chatApiUrl}/config/default`);
        const configResult = await configResponse.json();

        if (configResult.status === 'success') {
          setLLMConfig(configResult.config.llm);
          setAvailableModels(configResult.config.available_models);
        }
      } catch (error) {
        console.error('加载数据失败:', error);
        toast.error('加载配置失败');
      }
    };

    fetchData();
  }, [isV2]);

  // Auto scroll to bottom
  const scrollToBottom = () => {
    contentEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [generatedContent]);

  // Generate content
  const handleGenerate = async () => {
    if (!topic.trim() || isLoading || !selectedKB) {
      if (!selectedKB) {
        toast.error('请先选择知识库');
      }
      if (!topic.trim()) {
        toast.error('请输入研究课题');
      }
      return;
    }

    // 清空当前小节的内容
    setGeneratedContentBySection(prev => ({
      ...prev,
      [selectedSection.id]: ''
    }));
    setSourcesBySection(prev => ({
      ...prev,
      [selectedSection.id]: []
    }));
    setIsLoading(true);

    try {
      abortControllerRef.current = new AbortController();

      // 根据小节添加相关关键词，提升检索效果
      const sectionKeywords: Record<string, string> = {
        'application-background': '应用背景 产业需求 技术发展',
        'tech-principle': '技术原理 分类 工作方式',
        'working-mechanism': '工作原理 物理机制 结构',
        'research-status': '研究现状 文献综述 研究进展',
        'content-arrangement': '研究内容 章节安排 创新点'
      };

      // 构建检索 query：题目 + 核心技术 + 小节关键词（用于向量检索）
      const searchQuery = [
        topic,
        coreTech,
        sectionKeywords[selectedSection.id] || ''
      ].filter(Boolean).join(' ');

      // 构建完整的生成 prompt（用于 LLM 生成）
      // 使用 replaceAll 确保所有占位符都被替换（如 {topic} 可能出现多次）
      const generationPrompt = selectedSection.prompt
        .replaceAll('{topic}', topic || '')
        .replaceAll('{coreTech}', coreTech || '未指定')
        .replaceAll('{researchMethod}', researchMethod || '未指定')
        .replaceAll('{simSoftware}', simSoftware || '未指定');

      const response = await fetch(`${config.chatApiUrl}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          query: searchQuery,                    // 简短检索 query
          generation_prompt: generationPrompt,   // 完整生成 prompt
          collection_name: selectedKB.collection_id,
          llm_config: llmConfig,
          system_prompt: SYSTEM_PROMPT,
          top_k: 20,  // 增加检索数量以覆盖更多相关文献
          score_threshold: 0.2,
          use_reranker: false,
          stream: true,
          return_source: true,
          history: [],
        }),
        signal: abortControllerRef.current.signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();

      if (!reader) {
        throw new Error('无法读取响应流');
      }

      let accumulatedContent = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value);
        const lines = chunk.split('\n').filter(line => line.trim());

        for (const line of lines) {
          try {
            const data = JSON.parse(line);

            if (data.type === 'content') {
              accumulatedContent += data.data;
              setGeneratedContentBySection(prev => ({
                ...prev,
                [selectedSection.id]: accumulatedContent
              }));
            } else if (data.type === 'sources') {
              setSourcesBySection(prev => ({
                ...prev,
                [selectedSection.id]: data.data
              }));
            } else if (data.type === 'metadata') {
              console.log('生成元数据:', data.data);
            } else if (data.type === 'error') {
              console.error('生成错误:', data.data);
              toast.error(`生成失败: ${data.data.error}`);
            }
          } catch (e) {
            console.warn('解析流数据失败:', line, e);
          }
        }
      }

      toast.success(`${selectedSection.title}生成完成`);
    } catch (error: any) {
      if (error.name === 'AbortError') {
        console.log('请求已取消');
        toast.info('生成已取消');
      } else {
        console.error('生成失败:', error);
        toast.error('生成失败，请稍后重试');
      }
    } finally {
      setIsLoading(false);
      abortControllerRef.current = null;
    }
  };

  return (
    <div className="flex h-[calc(100vh-64px)]">
      {/* Left Prompt Panel */}
      <div className="w-[280px] glass-strong border-r border-[rgba(139,115,85,0.15)] flex flex-col">
        <div className="p-4 border-b border-[rgba(139,115,85,0.15)] flex items-center gap-2">
          <Sparkles size={18} className="text-[#a67c52]" />
          <h3 className="text-[#2d2418] font-semibold">绪论提示词</h3>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-2">
          {promptSections.map((section) => (
            <motion.div
              key={section.id}
              onClick={() => setSelectedSection(section)}
              className={`p-4 rounded-lg cursor-pointer transition-all ${selectedSection.id === section.id
                ? 'bg-[rgba(166,124,82,0.15)] border border-[rgba(166,124,82,0.25)]'
                : 'glass hover:bg-[rgba(166,124,82,0.08)]'
                }`}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
            >
              <div className="flex items-center gap-2 mb-2">
                <div className={`w-3 h-3 rounded-full ${selectedSection.id === section.id
                  ? 'bg-[#a67c52]'
                  : 'border border-[#8b7963]'
                  }`} />
                <span className="text-[#2d2418] font-semibold">{section.title}</span>
              </div>
              <p className="text-[#5c4a3a] text-xs line-clamp-3 pl-5">
                {section.prompt.split('\n')[0]}...
              </p>
            </motion.div>
          ))}
        </div>

        {/* Current Prompt Preview */}
        <div className="p-4 border-t border-[rgba(139,115,85,0.15)] h-[220px] flex-shrink-0">
          <div className="flex items-center gap-2 mb-2">
            <FileText size={14} className="text-[#a67c52]" />
            <span className="text-[#5c4a3a] text-xs font-medium">当前提示词</span>
          </div>
          <div className="glass-strong rounded-lg p-3 h-[calc(100%-28px)] overflow-y-auto scrollbar-seamless">
            <p className="text-[#2d2418] text-xs whitespace-pre-wrap">
              {selectedSection.prompt}
            </p>
          </div>
        </div>
      </div>

      {/* Main Generation Area */}
      <div className="flex-1 flex flex-col bg-[rgba(245,241,232,0.4)]">
        {/* Top Bar */}
        <div className="h-16 glass border-b border-[rgba(139,115,85,0.15)] px-6 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="relative">
              <select
                value={selectedKB?.collection_id || ''}
                onChange={(e) => {
                  const kb = knowledgeBases.find(k => k.collection_id === e.target.value);
                  setSelectedKB(kb || null);
                }}
                className="px-4 py-2 glass-strong border border-[rgba(139,115,85,0.15)] rounded-lg text-[#2d2418] font-medium appearance-none pr-10 cursor-pointer hover:bg-[rgba(166,124,82,0.08)] transition-all focus:outline-none focus:ring-2 focus:ring-[#a67c52]"
              >
                {knowledgeBases.length === 0 && <option value="">暂无知识库</option>}
                {knowledgeBases.map(kb => (
                  <option key={kb.collection_id} value={kb.collection_id}>
                    知识库: {kb.display_name}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} className="text-[#a67c52] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
            <div className="text-[#5c4a3a] text-sm flex items-center gap-2 font-medium">
              <BookOpen size={16} className="text-[#a67c52]" />
              <span>{selectedSection.title}</span>
            </div>
          </div>
          <motion.button
            onClick={() => setShowSettings(!showSettings)}
            className="w-9 h-9 rounded-lg glass hover:bg-[rgba(166,124,82,0.1)] flex items-center justify-center transition-all"
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
          >
            <Settings size={18} className={`${showSettings ? 'text-[#a67c52]' : 'text-[#8b7963]'} transition-colors`} />
          </motion.button>
        </div>

        {/* Structured Input Fields */}
        <div className="p-6 border-b border-[rgba(139,115,85,0.15)]">
          <div className="grid grid-cols-2 gap-4 mb-4">
            {/* 论文题目 */}
            <div>
              <label className="text-[#5c4a3a] text-sm mb-2 block font-medium">论文题目 <span className="text-red-500">*</span></label>
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="例如：基于磁控溅射的氧化铝薄膜沉积工艺研究"
                className="w-full px-4 py-3 glass-strong border border-[rgba(139,115,85,0.15)] rounded-lg text-[#2d2418] placeholder-[#a8937d] focus:outline-none focus:ring-2 focus:ring-[#a67c52] transition-all"
              />
            </div>
            {/* 核心技术 */}
            <div>
              <label className="text-[#5c4a3a] text-sm mb-2 block font-medium">核心技术</label>
              <input
                type="text"
                value={coreTech}
                onChange={(e) => setCoreTech(e.target.value)}
                placeholder="例如：ICP刻蚀、PECVD、流场仿真"
                className="w-full px-4 py-3 glass-strong border border-[rgba(139,115,85,0.15)] rounded-lg text-[#2d2418] placeholder-[#a8937d] focus:outline-none focus:ring-2 focus:ring-[#a67c52] transition-all"
              />
            </div>
            {/* 研究方法 */}
            <div>
              <label className="text-[#5c4a3a] text-sm mb-2 block font-medium">研究方法</label>
              <input
                type="text"
                value={researchMethod}
                onChange={(e) => setResearchMethod(e.target.value)}
                placeholder="例如：流体模型、混合模型、多尺度耦合"
                className="w-full px-4 py-3 glass-strong border border-[rgba(139,115,85,0.15)] rounded-lg text-[#2d2418] placeholder-[#a8937d] focus:outline-none focus:ring-2 focus:ring-[#a67c52] transition-all"
              />
            </div>
            {/* 仿真软件 */}
            <div>
              <label className="text-[#5c4a3a] text-sm mb-2 block font-medium">仿真软件</label>
              <input
                type="text"
                value={simSoftware}
                onChange={(e) => setSimSoftware(e.target.value)}
                placeholder="例如：COMSOL、ANSYS"
                className="w-full px-4 py-3 glass-strong border border-[rgba(139,115,85,0.15)] rounded-lg text-[#2d2418] placeholder-[#a8937d] focus:outline-none focus:ring-2 focus:ring-[#a67c52] transition-all"
              />
            </div>
          </div>
          {/* 生成按钮 */}
          <div className="flex justify-end">
            <motion.button
              onClick={handleGenerate}
              disabled={!topic.trim() || isLoading || !selectedKB}
              className="px-6 py-3 rounded-lg bg-gradient-to-r from-[#a67c52] to-[#8b7355] text-white font-medium flex items-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-md"
              whileHover={!isLoading && topic.trim() && selectedKB ? { scale: 1.05 } : {}}
              whileTap={!isLoading && topic.trim() && selectedKB ? { scale: 0.95 } : {}}
            >
              {isLoading ? <Loader2 size={20} className="animate-spin" /> : <Send size={20} />}
              <span>{isLoading ? '生成中...' : '生成'}</span>
            </motion.button>
          </div>
        </div>

        {/* Generated Content Area */}
        <div className="flex-1 overflow-y-auto p-6">
          {generatedContent ? (
            <div className="space-y-4">
              <div className="flex gap-3 items-start">
                <motion.div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#a67c52] to-[#8b7355] flex items-center justify-center flex-shrink-0 shadow-md">
                  <Bot size={22} className="text-white" />
                </motion.div>
                <div className="flex-1">
                  <motion.div className="bg-white rounded-xl p-5 shadow-md border border-[rgba(139,115,85,0.12)]">
                    <div className="prose prose-neutral max-w-none text-[#2d2418]">
                      <ReactMarkdown
                        remarkPlugins={[remarkMath]}
                        rehypePlugins={[rehypeKatex]}
                        components={{
                          h1: ({ node, ...props }) => <h1 className="text-xl text-gradient font-serif mb-3" {...props} />,
                          h2: ({ node, ...props }) => <h2 className="text-lg text-[#a67c52] font-serif font-semibold mb-2" {...props} />,
                          h3: ({ node, ...props }) => <h3 className="text-base text-[#a67c52] font-serif font-semibold mb-2" {...props} />,
                          p: ({ node, ...props }) => <p className="text-[#2d2418] mb-2 leading-relaxed" {...props} />,
                          ul: ({ node, ...props }) => <ul className="list-disc list-inside space-y-1 text-[#2d2418] mb-2" {...props} />,
                          ol: ({ node, ...props }) => <ol className="list-decimal list-inside space-y-1 text-[#2d2418] mb-2" {...props} />,
                          li: ({ node, ...props }) => <li className="text-[#2d2418]" {...props} />,
                          strong: ({ node, ...props }) => <strong className="text-[#8b7355] font-semibold" {...props} />,
                          em: ({ node, ...props }) => <em className="text-[#6b9080] italic" {...props} />,
                          code: ({ node, ...props }) => (
                            <code className="bg-[rgba(166,124,82,0.1)] text-[#6b9080] px-1.5 py-0.5 rounded text-sm font-mono" {...props} />
                          ),
                          pre: ({ node, ...props }) => (
                            <pre className="bg-[rgba(235,231,221,0.5)] p-3 rounded-lg overflow-x-auto my-2 border border-[rgba(139,115,85,0.12)]" {...props} />
                          ),
                          blockquote: ({ node, ...props }) => (
                            <blockquote className="border-l-4 border-[#a67c52] pl-4 py-2 my-2 text-[#5c4a3a] italic" {...props} />
                          ),
                          table: ({ node, ...props }) => (
                            <table className="w-full border border-[rgba(139,115,85,0.15)] rounded-lg my-2" {...props} />
                          ),
                          th: ({ node, ...props }) => (
                            <th className="border border-[rgba(139,115,85,0.15)] px-3 py-2 bg-[rgba(166,124,82,0.08)] text-[#8b7355] font-semibold" {...props} />
                          ),
                          td: ({ node, ...props }) => (
                            <td className="border border-[rgba(139,115,85,0.15)] px-3 py-2 text-[#2d2418]" {...props} />
                          ),
                        }}
                      >
                        {generatedContent}
                      </ReactMarkdown>
                      {isLoading && <span className="inline-block w-2 h-5 bg-[#a67c52] ml-1 animate-pulse" />}
                    </div>
                  </motion.div>

                  {/* Source Documents */}
                  {sources.length > 0 && (
                    <div className="mt-3">
                      <motion.button
                        onClick={() => setExpandedCitation(!expandedCitation)}
                        className="text-[#a67c52] text-sm flex items-center gap-1 px-3 py-1.5 glass rounded-lg border border-[rgba(166,124,82,0.15)] font-medium"
                      >
                        📚 引用来源 [{sources.length}个]
                        <ChevronDown size={14} className={`transition-transform ${expandedCitation ? 'rotate-180' : ''}`} />
                      </motion.button>
                      {expandedCitation && (
                        <div className="mt-3 space-y-2">
                          {sources.map((source, idx) => (
                            <div key={idx} className="bg-white border border-[rgba(139,115,85,0.15)] rounded-lg p-4 text-sm shadow-sm">
                              <div className="flex items-center gap-2 mb-2">
                                <span className="text-[#2d2418] font-medium">📄 {source.filename}</span>
                              </div>
                              <div className="flex gap-2 mb-3">
                                <span className="px-2 py-1 bg-[rgba(166,124,82,0.1)] text-[#a67c52] rounded-md text-xs font-semibold">
                                  相似度: {source.score.toFixed(3)}
                                </span>
                              </div>
                              <div className="text-[#5c4a3a] text-xs line-clamp-3">{source.chunk_text}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <div ref={contentEndRef} />
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-center">
              <div className="w-24 h-24 rounded-2xl bg-gradient-to-br from-[#a67c52] to-[#8b7355] flex items-center justify-center mb-6 shadow-lg">
                <FileText size={48} className="text-white" />
              </div>
              <h2 className="text-2xl text-gradient font-serif mb-3">论文辅助写作</h2>
              <p className="text-[#5c4a3a] max-w-md font-medium">
                {selectedKB
                  ? `已选择知识库「${selectedKB.display_name}」，请在左侧选择绪论小节，输入课题后点击生成`
                  : '请先选择一个知识库，然后输入课题即可生成绪论内容'}
              </p>
            </div>
          )}
        </div>

        {/* Settings Panel */}
        <AnimatePresence>
          {showSettings && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="glass-strong border-t border-[rgba(139,115,85,0.15)] overflow-hidden"
            >
              <div className="p-4 space-y-4">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-[#2d2418] font-semibold flex items-center gap-2">
                    <Settings size={16} className="text-[#a67c52]" />
                    模型配置
                  </h3>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[#5c4a3a] text-sm mb-2 block font-medium">模型选择</label>
                    <select
                      value={llmConfig.model_name}
                      onChange={(e) => setLLMConfig({ ...llmConfig, model_name: e.target.value })}
                      className="w-full px-3 py-2 glass-strong border border-[rgba(139,115,85,0.15)] rounded-lg text-[#2d2418] focus:outline-none focus:ring-2 focus:ring-[#a67c52]"
                    >
                      {availableModels.map(model => (
                        <option key={model.name} value={model.name}>
                          {model.display} ({model.provider})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[#5c4a3a] text-sm mb-2 block font-medium">Temperature: {llmConfig.temperature}</label>
                    <input
                      type="range"
                      min="0"
                      max="2"
                      step="0.1"
                      value={llmConfig.temperature}
                      onChange={(e) => setLLMConfig({ ...llmConfig, temperature: parseFloat(e.target.value) })}
                      className="w-full"
                    />
                    <div className="flex justify-between text-xs text-[#8b7963] mt-1 font-medium">
                      <span>精确</span>
                      <span>创造</span>
                    </div>
                  </div>

                  <div>
                    <label className="text-[#5c4a3a] text-sm mb-2 block font-medium">最大Token数</label>
                    <input
                      type="number"
                      min="100"
                      max="4000"
                      step="100"
                      value={llmConfig.max_tokens}
                      onChange={(e) => setLLMConfig({ ...llmConfig, max_tokens: parseInt(e.target.value) })}
                      className="w-full px-3 py-2 glass-strong border border-[rgba(139,115,85,0.15)] rounded-lg text-[#2d2418] focus:outline-none focus:ring-2 focus:ring-[#a67c52]"
                    />
                  </div>

                  <div>
                    <label className="text-[#5c4a3a] text-sm mb-2 block font-medium">API Key</label>
                    <input
                      type="password"
                      value={llmConfig.api_key}
                      onChange={(e) => setLLMConfig({ ...llmConfig, api_key: e.target.value })}
                      placeholder="sk-xxxxxxxxxxxx"
                      className="w-full px-3 py-2 glass-strong border border-[rgba(139,115,85,0.15)] rounded-lg text-[#2d2418] focus:outline-none focus:ring-2 focus:ring-[#a67c52]"
                    />
                  </div>
                </div>

                <div className="pt-2 text-xs text-[#8b7963] font-medium">
                  💡 提示：调整参数后立即生效，无需重启
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
