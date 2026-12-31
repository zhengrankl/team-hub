/* 团队管理系统 V1 — 演示数据（可通过“重置演示数据”恢复） */
window.SEED_DB = {
  version: 1,
  currentDeptId: 1,
  year: 2026,
  topN: 5,
  depts: [
    { id: 1, parent_id: 0, org_type: '部门', code: 'D-100', name: '产品研发中心', leader: '陈明远', position: '负责公司核心产品规划、研发交付与技术创新，支撑业务持续增长', headcount: 42, quota: 48, founded: '2019-03-01', duties: '产品规划、架构设计、研发交付、质量保障、技术体系建设' },
    { id: 2, parent_id: 1, org_type: '部门', code: 'D-101', name: '产品部', leader: '林晓雯', position: '负责需求洞察与产品路线图，连接业务与技术', headcount: 10, quota: 12, founded: '2019-03-01', duties: '用户研究、需求分析、产品设计与版本规划' },
    { id: 3, parent_id: 1, org_type: '部门', code: 'D-102', name: '平台研发部', leader: '周启航', position: '负责基础平台与公共组件建设，保障系统稳定性', headcount: 18, quota: 20, founded: '2019-06-01', duties: '基础架构、中间件、公共组件、性能优化' },
    { id: 4, parent_id: 1, org_type: '部门', code: 'D-103', name: '应用研发部', leader: '赵一凡', position: '负责业务应用开发与迭代交付', headcount: 14, quota: 16, founded: '2020-01-01', duties: '业务系统开发、版本交付、技术文档' },
    { id: 5, parent_id: 0, org_type: '部门', code: 'D-200', name: '市场运营中心', leader: '吴思琪', position: '负责品牌、市场推广与客户增长', headcount: 26, quota: 30, founded: '2019-01-01', duties: '品牌营销、渠道运营、客户活动' },
    { id: 6, parent_id: 0, org_type: '部门', code: 'D-300', name: '客户成功部', leader: '孙浩然', position: '负责客户交付、售后支持与续费增长', headcount: 22, quota: 25, founded: '2019-05-01', duties: '客户实施、技术支持、满意度管理' },
    { id: 7, parent_id: 0, org_type: '部门', code: 'D-400', name: '职能支持中心', leader: '郑雅静', position: '提供人力、行政、财务与 IT 基础保障', headcount: 16, quota: 18, founded: '2019-01-01', duties: '人力资源、行政后勤、财务管理、IT 支持' },
    { id: 8, parent_id: 3, org_type: '团队', code: 'T-1021', name: '基础架构组', leader: '周启航', position: '负责基础组件与中间件研发，支撑平台稳定性', headcount: 7, quota: 8, founded: '2021-04-01', duties: '基础架构演进、中间件维护、性能基线建设' },
    { id: 9, parent_id: 4, org_type: '团队', code: 'T-1031', name: '前端交付组', leader: '赵一凡', position: '负责业务前端开发与体验优化', headcount: 6, quota: 6, founded: '2021-07-01', duties: '前端组件开发、交互优化、版本联调' }
  ],
  businesses: [
    { id: 1, dept_id: 1, name: '年度产品路线图规划', scope: '统筹中心级产品方向、季度版本节奏与资源排布', boundary: '不含单客户定制需求承诺', io: '输入：市场与客户需求；输出：季度版本计划' },
    { id: 2, dept_id: 1, name: '核心系统研发与交付', scope: '平台及应用系统开发、测试、上线与灰度发布', boundary: '不含生产环境硬件运维', io: '输入：PRD 与架构方案；输出：可发布版本' },
    { id: 3, dept_id: 1, name: '技术体系与质量保障', scope: '代码规范、CI/CD、性能基线与故障复盘', boundary: '不含跨部门安全合规审计', io: '输入：质量指标；输出：技术基线报告' }
  ],
  collaborations: [
    { id: 1, from_dept_id: 1, to_dept_id: 5, type: '上下游', matter: '市场需求输入与产品发布协同', frequency: '每周', owner: '林晓雯', partner: '吴思琪', note: '需求变更需提前 2 周同步' },
    { id: 2, from_dept_id: 1, to_dept_id: 6, type: '上下游', matter: '版本交付、缺陷响应与客户反馈闭环', frequency: '每日', owner: '赵一凡', partner: '孙浩然', note: 'P0 缺陷 2 小时内响应' },
    { id: 3, from_dept_id: 1, to_dept_id: 7, type: '共享支撑', matter: '人员招聘、预算与办公资源保障', frequency: '每月', owner: '陈明远', partner: '郑雅静', note: '编制调整需季度前评审' },
    { id: 4, from_dept_id: 1, to_dept_id: 2, type: '联合项目', matter: '需求评审与原型确认', frequency: '每周', owner: '林晓雯', partner: '林晓雯', note: '中心内协同' },
    { id: 5, from_dept_id: 1, to_dept_id: 3, type: '联合项目', matter: '架构评审与公共组件共建', frequency: '每周', owner: '周启航', partner: '周启航', note: '中心内协同' },
    { id: 6, from_dept_id: 1, to_dept_id: 4, type: '联合项目', matter: '接口联调与版本集成', frequency: '每日', owner: '赵一凡', partner: '赵一凡', note: '中心内协同' }
  ],
  goals: [
    { id: 1, year: 2026, title: '核心产品交付准时率提升至 95%', type: 'KPI', metric: '版本准时交付数 / 计划交付数', target: '95%', weight: 30, owner: '陈明远', quarter: 'Q1-Q4', progress: 82, mode: 'auto', status: '正常', note: '按月统计版本交付台账' },
    { id: 2, year: 2026, title: '平台可用性达到 99.95%', type: 'KPI', metric: '月度可用时长占比', target: '99.95%', weight: 25, owner: '周启航', quarter: 'Q1-Q4', progress: 76, mode: 'manual', status: '需关注', note: '重点治理慢查询与单点故障' },
    { id: 3, year: 2026, title: '完成新一代架构升级与组件标准化', type: 'OKR', metric: '核心组件完成迁移比例', target: '100%', weight: 20, owner: '周启航', quarter: 'Q2-Q4', progress: 64, mode: 'manual', status: '正常', note: 'Q3 完成灰度切换' },
    { id: 4, year: 2026, title: '客户侧 P0/P1 缺陷闭环率 100%', type: 'KPI', metric: '按期闭环缺陷数 / 总缺陷数', target: '100%', weight: 15, owner: '赵一凡', quarter: 'Q1-Q4', progress: 90, mode: 'auto', status: '正常', note: '与客户成功部联合跟踪' },
    { id: 5, year: 2026, title: '团队技术能力与组织氛围建设', type: 'OKR', metric: '内部分享 ≥12 场、团建 ≥4 次', target: '12 场 / 4 次', weight: 10, owner: '林晓雯', quarter: 'Q1-Q4', progress: 70, mode: 'manual', status: '正常', note: '每季度至少 1 次技术分享会' }
  ],
  risks: [
    { id: 1, goal_id: 1, project: 'V4.0 版本交付', type: '风险', title: '核心模块联调延期，影响 V4.0 上线窗口', level: '高', impact: 5, owner: '赵一凡', due: '2026-12-20', status: '处理中', action: '增加 2 名开发资源，拆分非关键需求至 V4.1', note: '依赖第三方接口联调环境' },
    { id: 2, goal_id: 2, project: '稳定性专项', type: '问题', title: '订单主库慢查询导致高峰期响应超时', level: '高', impact: 5, owner: '周启航', due: '2026-12-15', status: '处理中', action: '完成索引优化并上线读写分离', note: '已影响 2 次大促' },
    { id: 3, goal_id: 3, project: '架构升级', type: '风险', title: '历史组件依赖复杂，迁移回退成本偏高', level: '中', impact: 4, owner: '周启航', due: '2027-01-10', status: '待处理', action: '建立双跑与灰度回滚机制', note: '需提前准备压测' },
    { id: 4, goal_id: 4, project: '客户问题闭环', type: '问题', title: '客户定制接口文档缺失导致反复沟通', level: '中', impact: 3, owner: '赵一凡', due: '2026-12-30', status: '处理中', action: '补齐接口文档模板并纳入提测准入', note: '' },
    { id: 5, goal_id: 1, project: 'V4.0 版本交付', type: '风险', title: '测试环境资源紧张，回归测试排期冲突', level: '中', impact: 3, owner: '林晓雯', due: '2027-01-05', status: '待处理', action: '与职能中心协调扩容测试服务器', note: '' },
    { id: 6, goal_id: 5, project: '团队建设', type: '问题', title: '年末交付高峰导致内部分享计划滞后', level: '低', impact: 2, owner: '林晓雯', due: '2027-01-20', status: '待处理', action: '调整至次年 Q1 集中补齐', note: '' },
    { id: 7, goal_id: 2, project: '稳定性专项', type: '风险', title: '监控告警规则覆盖不全，故障发现偏被动', level: '高', impact: 4, owner: '周启航', due: '2026-12-25', status: '已关闭', action: '已补充 18 项核心告警并完成演练', note: '关闭于 2026-12-18' }
  ],
  affairs: [
    { id: 1, category: 'IT', name: '研发环境与代码仓库管理', duty: '维护 GitLab、CI/CD 流水线与制品库，保障构建可用性', owner: '周启航', partner: '李哲', goal_id: 3, target: '构建成功率 ≥ 99%，平均构建时长 ≤ 8 分钟', progress: 88, note: '每月出具环境健康报告' },
    { id: 2, category: '行政', name: '中心办公资产与工位管理', duty: '工位分配、设备领用与盘点', owner: '郑雅静', partner: '王琳', goal_id: 5, target: '资产台账准确率 100%，季度盘点 1 次', progress: 95, note: '' },
    { id: 3, category: '人力', name: '招聘与新人入职带教', duty: '协同发布岗位、面试安排与新人 30/60/90 天带教', owner: '陈明远', partner: '郑雅静', goal_id: 5, target: '年度关键岗位到岗率 ≥ 90%', progress: 78, note: '当前 2 个后端岗位在招' },
    { id: 4, category: '安全', name: '代码安全扫描与漏洞修复跟踪', duty: '组织依赖漏洞扫描、密钥泄露检查与整改闭环', owner: '周启航', partner: '赵一凡', goal_id: 2, target: '高危漏洞 72 小时内闭环', progress: 85, note: '接入自动化扫描' },
    { id: 5, category: '文化', name: '技术分享与团队活动策划', duty: '组织月度技术分享、季度团建与荣誉申报', owner: '林晓雯', partner: '王琳', goal_id: 5, target: '全年分享 ≥12 场，团建 ≥4 次', progress: 70, note: '已完成 8 场分享、3 次团建' },
    { id: 6, category: '财务', name: '中心年度预算与费用跟踪', duty: '编制年度预算、月度费用核对与偏差说明', owner: '陈明远', partner: '郑雅静', goal_id: 1, target: '预算执行偏差 ≤ 5%', progress: 92, note: '' }
  ],
  affair_likes: [
    { id: 1, affair_id: 5, user_name: '陈明远', message: '技术分享场场有干货，组织得很用心', date: '2026-02-27', year: 2026, quarter: 'Q1' },
    { id: 2, affair_id: 1, user_name: '赵一凡', message: '流水线提速明显，构建排队少多了', date: '2026-03-12', year: 2026, quarter: 'Q1' },
    { id: 3, affair_id: 3, user_name: '郑雅静', message: '新人带教计划清晰，到岗衔接很顺', date: '2026-03-20', year: 2026, quarter: 'Q1' },
    { id: 4, affair_id: 5, user_name: '周启航', message: '', date: '2026-03-28', year: 2026, quarter: 'Q1' },
    { id: 5, affair_id: 1, user_name: '林晓雯', message: '环境健康报告很及时，心里有底', date: '2026-04-15', year: 2026, quarter: 'Q2' },
    { id: 6, affair_id: 4, user_name: '赵一凡', message: '漏洞扫描接入自动化后省了不少人力', date: '2026-05-08', year: 2026, quarter: 'Q2' },
    { id: 7, affair_id: 5, user_name: '王琳', message: '团建安排贴心，参与度很高', date: '2026-05-22', year: 2026, quarter: 'Q2' },
    { id: 8, affair_id: 6, user_name: '郑雅静', message: '预算偏差说明清楚，对账效率高', date: '2026-06-10', year: 2026, quarter: 'Q2' },
    { id: 9, affair_id: 2, user_name: '王琳', message: '资产盘点一次通过，台账很规范', date: '2026-06-25', year: 2026, quarter: 'Q2' },
    { id: 10, affair_id: 5, user_name: '陈明远', message: '季度团建氛围拉满，大家反馈很好', date: '2026-07-18', year: 2026, quarter: 'Q3' },
    { id: 11, affair_id: 3, user_name: '陈明远', message: '关键岗位到岗进度不错，继续加油', date: '2026-08-05', year: 2026, quarter: 'Q3' },
    { id: 12, affair_id: 1, user_name: '周启航', message: '', date: '2026-08-20', year: 2026, quarter: 'Q3' },
    { id: 13, affair_id: 4, user_name: '周启航', message: '高危漏洞 72 小时闭环执行到位', date: '2026-09-09', year: 2026, quarter: 'Q3' },
    { id: 14, affair_id: 2, user_name: '郑雅静', message: '季度盘点准时完成，账实一致', date: '2026-09-28', year: 2026, quarter: 'Q3' },
    { id: 15, affair_id: 6, user_name: '陈明远', message: '费用跟踪及时，预算执行健康', date: '2026-10-16', year: 2026, quarter: 'Q4' },
    { id: 16, affair_id: 5, user_name: '赵一凡', message: '秋季徒步复盘会收获很多改进建议', date: '2026-10-20', year: 2026, quarter: 'Q4' },
    { id: 17, affair_id: 1, user_name: '李哲', message: '制品库权限治理后清爽多了', date: '2026-11-07', year: 2026, quarter: 'Q4' },
    { id: 18, affair_id: 5, user_name: '陈明远', message: '第 8 期慢查询治理分享，28 人参与，赞', date: '2026-11-08', year: 2026, quarter: 'Q4' },
    { id: 19, affair_id: 2, user_name: '王琳', message: '工位调整响应很快', date: '2026-11-26', year: 2026, quarter: 'Q4' },
    { id: 20, affair_id: 3, user_name: '郑雅静', message: '', date: '2026-12-05', year: 2026, quarter: 'Q4' },
    { id: 21, affair_id: 4, user_name: '赵一凡', message: '密钥泄露检查覆盖全面', date: '2026-12-12', year: 2026, quarter: 'Q4' },
    { id: 22, affair_id: 6, user_name: '郑雅静', message: '年终费用核对有条不紊', date: '2026-12-20', year: 2026, quarter: 'Q4' }
  ],
  culture: [
    { id: 1, kind: '团队风采', title: 'V4.0 攻坚小组连续作战，保障灰度发布', date: '2026-12-12', author: '林晓雯', tags: '攻坚,交付', content: '距上线还有 5 天，联调小组主动拆解阻塞项，每日站会同步进度，最终按计划完成灰度。', image: '' },
    { id: 2, kind: '荣誉榜', title: '年度技术创新奖 — 平台稳定性提升项目', date: '2026-11-28', author: '周启航', tags: '公司级,技术创新', content: '授予方：公司技术委员会。表彰平台可用性从 99.8% 提升至 99.95%，并完成 18 项核心监控告警建设。', image: '' },
    { id: 3, kind: '团建活动总结', title: '秋季户外徒步与复盘会总结', date: '2026-10-18', author: '林晓雯', tags: '团建,34人参与', content: '34 名成员参与，上午完成 12 公里徒步，下午开展跨小组复盘与年度目标共创，共收集改进建议 21 条并纳入 Q4 行动项。', image: '' },
    { id: 4, kind: '荣誉榜', title: '季度客户满意度标杆团队', date: '2026-09-30', author: '赵一凡', tags: '季度,客户认可', content: '授予方：客户成功部。P0/P1 缺陷闭环率连续两季度 100%。', image: '' },
    { id: 5, kind: '团队风采', title: '第 8 期技术分享：《慢查询治理实践》', date: '2026-11-06', author: '周启航', tags: '技术分享,内部分享', content: '结合订单主库真实案例讲解索引设计与执行计划分析，28 人参与，材料已归档至知识库。', image: '' }
  ]
};
