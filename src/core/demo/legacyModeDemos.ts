import type { AiProviderId, AiScanResult, AnalysisMode } from '../ai/types.ts';

export function buildLegacyDemoScanResult(params: {
  readonly mode: AnalysisMode;
  readonly width: number;
  readonly height: number;
  readonly provider: AiProviderId;
  readonly providerLabel: string;
  readonly model: string;
}): AiScanResult {
  const { mode, width, height, provider, providerLabel, model } = params;
  const cx = Math.round(width * 0.44);
  const cy = Math.round(height * 0.46);
  const rx = Math.round(Math.min(width, height) * 0.2);
  const ry = Math.round(Math.min(width, height) * 0.16);

  if (mode === 'qa-annotate') {
    return {
      provider,
      providerLabel,
      mode,
      model: `${model} (离线演示)`,
      diagnosis:
        '【通用问答与标注演示】已通过引线与文字标签在原图旁空白处添加批注（未重描原画），点击右侧“确认写入笔记”即可合并保存为永久笔记。',
      tracePaths: [
        {
          id: 'demo-qa-1',
          d: `M ${cx} ${cy - ry + 15} L ${cx + rx + 40} ${cy - ry - 30}`,
          stepLabel: '引出顶部结构标注引线',
          color: '#10b981',
        },
        {
          id: 'demo-qa-2',
          d: `M ${cx + rx - 15} ${cy} L ${cx + rx + 55} ${cy}`,
          stepLabel: '引出表层结构标注引线',
          color: '#10b981',
        },
        {
          id: 'demo-qa-3',
          d: `M ${cx - 10} ${cy + 25} L ${cx + rx + 45} ${cy + ry + 20}`,
          stepLabel: '引出核心结构标注引线',
          color: '#10b981',
        },
      ],
      traceLabels: [
        {
          id: 'demo-qa-lbl-1',
          text: '果蒂 / 顶部',
          x: cx + rx + 95,
          y: cy - ry - 32,
          color: '#10b981',
          fontSize: 18,
          stepIndex: 0,
        },
        {
          id: 'demo-qa-lbl-2',
          text: '外层轮廓',
          x: cx + rx + 105,
          y: cy,
          color: '#10b981',
          fontSize: 18,
          stepIndex: 1,
        },
        {
          id: 'demo-qa-lbl-3',
          text: '主体核心',
          x: cx + rx + 95,
          y: cy + ry + 22,
          color: '#10b981',
          fontSize: 18,
          stepIndex: 2,
        },
      ],
    };
  }

  if (mode === 'art-redline') {
    return {
      provider,
      providerLabel,
      mode,
      model: `${model} (离线演示)`,
      diagnosis:
        '【结构红线演示】仅在需要调整的部位绘制新增中心轴与修正轮廓线，并附上文字说明，未重描已有正确笔迹。',
      tracePaths: [
        {
          id: 'demo-art-1',
          d: `M ${cx} ${cy - ry - 40} L ${cx} ${cy + ry + 40}`,
          stepLabel: '标出垂直中心对称轴',
        },
        {
          id: 'demo-art-2',
          d: `M ${cx - rx} ${cy - ry * 0.35} Q ${cx} ${cy - ry * 1.15} ${cx + rx} ${cy - ry * 0.35}`,
          stepLabel: '提示顶部建议弧线',
        },
      ],
      traceLabels: [
        {
          id: 'demo-art-lbl-1',
          text: '中心轴基准',
          x: cx,
          y: cy - ry - 58,
          color: '#f43f5e',
          fontSize: 17,
          stepIndex: 0,
        },
        {
          id: 'demo-art-lbl-2',
          text: '顶部可再饱满些',
          x: cx + rx + 35,
          y: cy - ry * 0.65,
          color: '#f43f5e',
          fontSize: 16,
          stepIndex: 1,
        },
      ],
    };
  }

  return {
    provider,
    providerLabel,
    mode,
    model: `${model} (离线演示)`,
    diagnosis:
      '【理科辅助线演示】在 C4–G7 区域仅补充新增垂线 CD 与直角标注，方便对照求解并写入笔记。',
    tracePaths: [
      {
        id: 'demo-stem-1',
        d: `M ${cx} ${cy - ry} L ${cx} ${cy + ry}`,
        stepLabel: '作底边垂线 CD（新增辅助线）',
      },
      {
        id: 'demo-stem-2',
        d: `M ${cx} ${cy + ry - 18} L ${cx + 18} ${cy + ry - 18} L ${cx + 18} ${cy + ry}`,
        stepLabel: '标出直角符号',
      },
    ],
    traceLabels: [
      {
        id: 'demo-stem-lbl-1',
        text: 'h (高线)',
        x: cx - 42,
        y: cy,
        color: '#06b6d4',
        fontSize: 18,
        stepIndex: 0,
      },
      {
        id: 'demo-stem-lbl-2',
        text: '90°',
        x: cx + 38,
        y: cy + ry - 26,
        color: '#06b6d4',
        fontSize: 16,
        stepIndex: 1,
      },
    ],
  };
}
