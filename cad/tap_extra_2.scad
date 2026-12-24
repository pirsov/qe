// tap_extra_2 ДОП: 15 pockets
$fn = 28;
panel_w = 135.0;
panel_l = 205.7;
panel_h = 16.55;
hinge_r = 4.0;
hinge_d = 3.3;
knuckle = 7.5;

module pocket(x, cy, tool, length) {
  // Channel is wider than the tool. The top lips are narrower, so the tool snaps in.
  bite = min(0.55, max(0.24, tool * 0.07));
  ch = tool + 0.70;
  opening = max(0.85, tool - bite);
  cz = panel_h - ch/2 - 0.45;
  translate([x, cy, cz]) rotate([0, 90, 0]) cylinder(h=length, d=ch);
  translate([x, cy - opening/2, cz]) cube([length, opening, panel_h - cz + 0.15]);
}

module mark(txt, x, cy) {
  translate([x, cy, panel_h - 0.6])
    linear_extrude(0.75) text(txt, size=3.2, font="Noto Sans", halign="left", valign="center");
}

module knuckles(side) {
  x = side == "left" ? -hinge_r + 0.6 : panel_w + hinge_r - 0.6;
  n = max(1, floor((panel_l - 10) / (knuckle * 2)));
  start = (panel_l - (n * 2 - 1) * knuckle) / 2;
  shift = side == "right" ? knuckle : 0;
  for (i = [0 : n - 1]) {
    yy = start + shift + i * knuckle * 2;
    translate([x, yy + knuckle/2, panel_h]) rotate([90, 0, 0])
      cylinder(h=knuckle, r=hinge_r, center=true);
  }
}

module pin_hole(side) {
  x = side == "left" ? -hinge_r + 0.6 : panel_w + hinge_r - 0.6;
  translate([x, -1, panel_h]) rotate([-90, 0, 0]) cylinder(h=panel_l + 2, d=hinge_d);
}

difference() {
  union() {
    cube([panel_w, panel_l, panel_h]);
    knuckles("left");
    knuckles("right");
  }
  pin_hole("left");
  pin_hole("right");
  mark("ДОП", 1.2, panel_l - 3.2);
  pocket(16.500, 8.750, 8.00, 94.00);
  pocket(16.500, 18.950, 8.00, 94.00);
  mark("M9", 4.500, 29.650);
  pocket(16.500, 29.650, 9.00, 94.00);
  pocket(16.500, 40.850, 9.00, 94.00);
  mark("M10", 4.500, 52.550);
  pocket(16.500, 52.550, 10.00, 104.00);
  pocket(16.500, 64.750, 10.00, 104.00);
  pocket(16.500, 76.950, 10.00, 104.00);
  mark("M11", 4.500, 89.650);
  pocket(16.500, 89.650, 11.00, 104.00);
  pocket(16.500, 102.850, 11.00, 104.00);
  mark("M12", 4.500, 116.550);
  pocket(16.500, 116.550, 12.00, 114.00);
  pocket(16.500, 130.750, 12.00, 114.00);
  pocket(16.500, 144.950, 12.00, 114.00);
  pocket(16.500, 159.150, 12.00, 114.00);
  mark("M13", 4.500, 173.850);
  pocket(16.500, 173.850, 13.00, 114.00);
  pocket(16.500, 189.050, 13.00, 114.00);
}
