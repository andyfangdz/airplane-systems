# P-factor

The FAA describes asymmetric propeller loading for clockwise rotation viewed from the pilot's seat. At a positive angle to the airflow the descending blade encounters a higher resultant airspeed, shifting the center of thrust right and yawing the nose left. Alignment of the shaft with the flow eliminates that asymmetry. See the [Pilot’s Handbook of Aeronautical Knowledge, chapter 5, pp. 5-32–5-33, figure 5-51](https://www.faa.gov/sites/faa.gov/files/07_phak_ch5_0.pdf#page=32).

The drawing samples two opposite blades at the same radius. Each arrow shows relative forward thrust at that blade’s current position. A first-harmonic loading pattern makes the difference proportional to the in-plane component of the airflow and the blade’s vertical velocity. The plan view averages the pair over one revolution. Arrow lengths, the loading gain, rotation speed and the control ranges are illustrative. The thrust setting scales the forces directly. The study isolates P-factor and does not model a specific propeller or the aircraft’s response to a yawing moment.

## Blade side views

The profiles show the same cambered section and 16° geometric blade angle as the 3D propeller at 75% radius. They compare the nine and three o’clock positions with both leading edges facing left. The FAA defines blade angle from the plane of rotation and angle of attack from the local relative wind in [figure 5-44, p. 5-29](https://www.faa.gov/sites/faa.gov/files/07_phak_ch5_0.pdf#page=29).

For this illustrative velocity triangle, rotational speed at the section is one unit. The fixed forward airspeed is chosen to give 3° of angle of attack in axial flow, within the handbook's example efficient range of 2°–4°. At shaft incidence θ the axial velocity is V cos θ and the tangential relative speed is 1 + V sin θ on the descending side and 1 − V sin θ on the rising side. The inflow angle is atan2(axial, tangential). Subtracting it from geometric pitch gives blade angle of attack. This comparison omits induced flow. The thrust setting scales the separate qualitative force model.
