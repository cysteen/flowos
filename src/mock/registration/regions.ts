interface RegionNode {
  value: string;
  label: string;
  children?: RegionNode[];
}
function lv(items: string[]): RegionNode[] {
  return items.map((v) => ({ value: v, label: v }));
}
export const REGION_OPTIONS: RegionNode[] = [
  {
    value: '北京市', label: '北京市',
    children: [{ value: '北京市', label: '北京市', children: lv(['朝阳区', '海淀区', '东城区', '西城区', '丰台区']) }],
  },
  {
    value: '上海市', label: '上海市',
    children: [{ value: '上海市', label: '上海市', children: lv(['浦东新区', '徐汇区', '黄浦区', '静安区', '闵行区']) }],
  },
  {
    value: '安徽省', label: '安徽省',
    children: [
      { value: '合肥市', label: '合肥市', children: lv(['蜀山区', '包河区', '庐阳区', '瑶海区', '高新区']) },
      { value: '芜湖市', label: '芜湖市', children: lv(['镜湖区', '弋江区', '鸠江区']) },
    ],
  },
  {
    value: '广东省', label: '广东省',
    children: [
      { value: '广州市', label: '广州市', children: lv(['天河区', '越秀区', '海珠区', '番禺区']) },
      { value: '深圳市', label: '深圳市', children: lv(['南山区', '福田区', '罗湖区', '宝安区']) },
    ],
  },
  {
    value: '浙江省', label: '浙江省',
    children: [
      { value: '杭州市', label: '杭州市', children: lv(['西湖区', '余杭区', '滨江区', '拱墅区']) },
      { value: '宁波市', label: '宁波市', children: lv(['海曙区', '江北区', '鄞州区']) },
    ],
  },
  {
    value: '江苏省', label: '江苏省',
    children: [
      { value: '南京市', label: '南京市', children: lv(['玄武区', '鼓楼区', '建邺区', '江宁区']) },
      { value: '苏州市', label: '苏州市', children: lv(['姑苏区', '工业园区', '吴中区']) },
    ],
  },
];
