import { drops } from "../../../fixtures/discovery";
import { Icon } from "@/components/ui/Icon";
import { Discovery } from "@/modules/drops/Discovery";
import "./student.css";

export default function Home() {
  return (
    <>
      <header>
        <div className="wrap top">
          <div className="brand"><span><Icon name="bowl" /></span>Campus Drops</div>
          <div className="location">
            <Icon name="pin" />
            <div><strong>Hostel Main Gate</strong><small>North Campus · Pickup</small></div>
          </div>
          <div className="student"><Icon name="person" /><span className="sr-only">Demo student</span></div>
        </div>
      </header>
      <main className="wrap">
        <div className="intro">
          <span>Team TriMomo · Prototype</span>
          <p>Order individually.<br /><em>Save collectively.</em></p>
          <small>Shared campus pickup · Simulated meals and prices</small>
        </div>
        <Discovery drops={drops} />
      </main>
    </>
  );
}
