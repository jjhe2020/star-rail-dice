# 第三方组件、配音与美术素材

## 《崩坏：星穹铁道》素材

本项目是独立制作的非官方同人游戏。角色立绘、头像、行迹图标、货币与遗失晶块图标、奇物与装备图、敌人和场景美术，以及相关名称和标识，归米哈游及各自权利人所有。项目的 MIT 授权适用于原创代码及其附带的原创软件文档。游戏截图和图鉴中的原作美术同样保留原有权利。

来源清单逐项记录本地文件、原作条目、原图地址和 SHA-256 校验值。[素材来源清单](完整游戏设计/美术/素材来源.json) · [离线美术图鉴](完整游戏设计/美术/美术图鉴.html)

### 模型动作借物表

以下角色及武器模型版权归 miHoYo。动作、镜头、棋盘特效与时序由本项目制作。动作图集保留其所使用的模型和贴图的原有权利，美术资产不适用本项目的 MIT 许可证。游戏载入预渲染图集，原始模型和贴图归档在制作端。

| 角色与形态 | 模型编辑 | 官方配布规则 | 本地原包的下载来源 |
| --- | --- | --- | --- |
| 三月七（存护，弓与箭） | 神帝宇 | [三月七](https://www.aplaybox.com/details/model/CLCDE3lCEAbR) | [B 站跃迁特别招募](https://www.bilibili.com/blackboard/activity-Hk1xELkY1x.html) |
| 丹恒（巡猎，长枪） | 神帝宇 | [丹恒](https://www.aplaybox.com/details/model/IN7LesFUd7DJ) | [B 站跃迁特别招募](https://www.bilibili.com/blackboard/activity-Hk1xELkY1x.html) |
| 黑塔（四星人偶，锤） | 神帝宇 | [黑塔](https://www.aplaybox.com/details/model/0dSde2NajZJV) | [B 站 1.1 创作者活动](https://www.bilibili.com/blackboard/activity-NJHgRB8RXx.html) |
| 艾丝妲（法杖） | 流云景 | [艾丝妲](https://www.aplaybox.com/details/model/4z4uMPjEw90d) | [快手星铁素材库](https://docs.qingque.cn/d/home/eZQC_IP9bdLf7JauYUuL0GVbk?identityId=22NZbj8fX7c) |
| 娜塔莎（榴弹枪） | 神帝宇 | [娜塔莎](https://www.aplaybox.com/details/model/AGfAqLtzZvYm) | [快手星铁素材库](https://docs.qingque.cn/d/home/eZQC_IP9bdLf7JauYUuL0GVbk?identityId=22NZbj8fX7c) |
| 开拓者「星」（物理毁灭，球棒） | 神帝宇 | [开拓者·女](https://www.aplaybox.com/details/model/sCMNoZdbjDi1) | [B 站跃迁特别招募](https://www.bilibili.com/blackboard/activity-Hk1xELkY1x.html) |

## 战斗音效

六名角色的招式音效使用 AudioLDM 生成的冰裂、风声、金属撞击、星铃、药瓶和球棒声，再按招式编排起手、命中与余响。游戏离线播放已混制的立体声音频。制作端使用萨里大学 CVSSP 发布的 `audioldm-s-full-v2`，模型权重的许可证为 CC BY-NC-SA 4.0，权重保存在制作端。[模型卡与许可](https://huggingface.co/cvssp/audioldm-s-full-v2)

## 战斗中文配音

游戏使用下列六名角色在《崩坏：星穹铁道》二倍速回合制战斗中的普通话原声。30 条录音取自正式客户端 4.7.0 中文语音包，各自对应实际出招事件的 `double_speed` 分支。每人有两条普攻、两条战技和一条终结技施放录音，包含台词和发力声。下表的 HoYoWiki 页面提供角色和配音演员资料。这些录音与表演的相关权利归各自权利人所有，排除在本项目 MIT 许可范围之外。

| 角色与形态 | 中文配音（按官方页面署名） | 官方出处 |
| --- | --- | --- |
| 三月七（存护） | 诺亚 | [HoYoWiki · 三月七](https://wiki.hoyolab.com/pc/hsr/entry/7?lang=zh-cn) |
| 丹恒（巡猎） | 鱼冻 | [HoYoWiki · 丹恒](https://wiki.hoyolab.com/pc/hsr/entry/8?lang=zh-cn) |
| 黑塔（四星人偶） | 侯小菲 | [HoYoWiki · 黑塔](https://wiki.hoyolab.com/pc/hsr/entry/13?lang=zh-cn) |
| 艾丝妲 | 龟娘 | [HoYoWiki · 艾丝妲](https://wiki.hoyolab.com/pc/hsr/entry/12?lang=zh-cn) |
| 娜塔莎 | 秦紫翼 | [HoYoWiki · 娜塔莎](https://wiki.hoyolab.com/pc/hsr/entry/18?lang=zh-cn) |
| 开拓者「星」（物理毁灭） | 陈婷婷 | [HoYoWiki · 开拓者](https://wiki.hoyolab.com/pc/hsr/entry/6?lang=zh-cn) |

星使用物理毁灭形态的女声。她的终结技采用扩散挥棒事件 `Ev_vo_avatar_skill02_cast_playergirl` 二倍速分支中的一段发力声。

## cannon.js

游戏通过 `station/vendor/cannon.min.js` 计算刚体碰撞。cannon.js 采用 MIT 许可证，版权声明为 `Copyright (c) 2015 cannon.js Authors`。随本项目分发的副本保留了原版权和许可文本。[cannon.js 许可证](station/vendor/CANNON-LICENSE.txt)
