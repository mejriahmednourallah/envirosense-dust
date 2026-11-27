const m = min => min * 60;
export const SCENARIOS = {
  S1: { label: 'Normal, window closed', startHour: 9, commands: [] },
  S2: { label: 'Outdoor dust event, window closed', startHour: 9, commands: [{ at:m(20), cmd:{type:'weather', pmEvent:80, hours:0.75} }] },
  S3: { label: 'Outdoor event + window opened', startHour: 9, commands: [{at:m(20),cmd:{type:'weather',pmEvent:80,hours:0.75}},{at:m(28),cmd:{type:'window',open:true}},{at:m(46),cmd:{type:'window',open:false}}] },
  S4: { label: 'Indoor dust source (P2)', startHour: 9, commands: [{at:m(20),cmd:{type:'machine',id:'P2',on:true}},{at:m(35),cmd:{type:'machine',id:'P2',on:false}}] },
  S5: { label: 'Indoor sensor dropout (P1)', startHour: 9, commands: [{at:m(20),cmd:{type:'inject',fault:'dropout',target:'Unit_P1',minutes:20}}] },
  S6: { label: 'Window open, clean outside', startHour: 9, commands: [{at:m(10),cmd:{type:'window',open:true}}] },
};
