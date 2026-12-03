// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @dev The proxy and both token implementations share this append-only storage layout.
abstract contract ControlsLedger {
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => bool) public hasMintRole;
    uint16 public feeBps;
    address public feeRecipient;
    bool public paused;
    bool public handedOff;
    uint256 public pauseEpoch;

    bytes32 internal constant IMPLEMENTATION_SLOT =
        0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc;
    bytes32 internal constant ADMIN_SLOT =
        0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103;
    error NotAuthority();
    error InvalidAddress();
    event Transfer(address indexed from,address indexed to,uint256 value);
    event Approval(address indexed owner,address indexed spender,uint256 value);

    function authority() public view returns (address current) {
        assembly { current := sload(ADMIN_SLOT) }
    }

    modifier onlyAuthority() {
        if (msg.sender != authority()) revert NotAuthority();
        _;
    }
}

interface IControlsControllerTarget {
    function target() external view returns (address);
}

contract ControlsProxy is ControlsLedger {
    address public immutable responder;
    uint16 public constant MAX_FEE_BPS = 100;
    error AlreadyHandedOff();
    error BadController();
    error FeeOutOfRange();
    error NotResponder();
    error InvalidPauseState();
    error BadImplementation();
    event AuthorityTransferred(address indexed previous,address indexed next);
    event Upgraded(address indexed implementation);
    event MintRoleSet(address indexed account,bool enabled);
    event FeeSet(uint16 feeBps,address indexed recipient);
    event Paused(address indexed responder,uint256 epoch);
    event Reopened(uint256 epoch);

    constructor(address implementation_,address responder_,address initialHolder_) {
        if (implementation_.code.length == 0) revert BadImplementation();
        if (responder_ == address(0) || initialHolder_ == address(0)) revert InvalidAddress();
        responder = responder_;
        feeRecipient = initialHolder_;
        assembly {
            sstore(ADMIN_SLOT, caller())
            sstore(IMPLEMENTATION_SLOT, implementation_)
        }
        totalSupply = 1000 ether;
        balanceOf[initialHolder_] = totalSupply;
        emit Transfer(address(0),initialHolder_,totalSupply);
        emit Upgraded(implementation_);
        emit AuthorityTransferred(address(0),msg.sender);
    }

    function implementation() external view returns (address current) {
        assembly { current := sload(IMPLEMENTATION_SLOT) }
    }

    /// @dev One handoff. The controller has no general call or authority reassignment entrypoint.
    function handoff(address next) external onlyAuthority {
        if (handedOff) revert AlreadyHandedOff();
        if (next.code.length == 0 || IControlsControllerTarget(next).target() != address(this))
            revert BadController();
        handedOff = true;
        assembly { sstore(ADMIN_SLOT,next) }
        emit AuthorityTransferred(msg.sender,next);
    }

    function upgradeToAndCall(address next,bytes calldata initialization) external onlyAuthority {
        if (next.code.length == 0 || next == address(this)) revert BadImplementation();
        assembly { sstore(IMPLEMENTATION_SLOT,next) }
        emit Upgraded(next);
        if (initialization.length != 0) {
            (bool ok, bytes memory reason) = next.delegatecall(initialization);
            if (!ok) assembly ("memory-safe") { revert(add(reason,32),mload(reason)) }
        }
    }

    function setMintRole(address account,bool enabled) external onlyAuthority {
        if (account == address(0)) revert InvalidAddress();
        hasMintRole[account] = enabled;
        emit MintRoleSet(account,enabled);
    }

    function setFee(uint16 bps,address recipient) external onlyAuthority {
        if (bps > MAX_FEE_BPS) revert FeeOutOfRange();
        if (recipient == address(0)) revert InvalidAddress();
        feeBps=bps;
        feeRecipient=recipient;
        emit FeeSet(bps,recipient);
    }

    function pause() external {
        if (msg.sender != responder) revert NotResponder();
        if (paused) revert InvalidPauseState();
        paused=true;
        ++pauseEpoch;
        emit Paused(msg.sender,pauseEpoch);
    }

    function reopen() external onlyAuthority {
        if (!paused) revert InvalidPauseState();
        paused=false;
        emit Reopened(pauseEpoch);
    }

    fallback() external {
        assembly {
            let impl := sload(IMPLEMENTATION_SLOT)
            calldatacopy(0,0,calldatasize())
            let ok := delegatecall(gas(),impl,0,calldatasize(),0,0)
            returndatacopy(0,0,returndatasize())
            if iszero(ok) { revert(0,returndatasize()) }
            return(0,returndatasize())
        }
    }
}

contract ControlsTokenV1 is ControlsLedger {
    string public constant name="GH0ST Cutover Controls Demo";
    string public constant symbol="CUTCTRL";
    uint8 public constant decimals=18;
    error NotMinter();
    error TransfersPaused();
    error InsufficientBalance();
    error InsufficientAllowance();

    function version() external pure virtual returns (uint256) { return 1; }

    function mint(address account,uint256 value) external {
        if (paused) revert TransfersPaused();
        if (!hasMintRole[msg.sender]) revert NotMinter();
        if (account == address(0)) revert InvalidAddress();
        totalSupply += value;
        balanceOf[account] += value;
        emit Transfer(address(0),account,value);
    }

    function transfer(address recipient,uint256 value) external returns (bool) {
        _transfer(msg.sender,recipient,value);
        return true;
    }

    function approve(address spender,uint256 value) external returns (bool) {
        if (spender == address(0)) revert InvalidAddress();
        allowance[msg.sender][spender]=value;
        emit Approval(msg.sender,spender,value);
        return true;
    }

    function transferFrom(address sender,address recipient,uint256 value) external returns (bool) {
        uint256 permitted=allowance[sender][msg.sender];
        if (permitted != type(uint256).max) {
            if (value > permitted) revert InsufficientAllowance();
            allowance[sender][msg.sender]=permitted-value;
        }
        _transfer(sender,recipient,value);
        return true;
    }

    function _transfer(address sender,address recipient,uint256 value) internal {
        if (paused) revert TransfersPaused();
        if (sender == address(0) || recipient == address(0)) revert InvalidAddress();
        if (balanceOf[sender]<value) revert InsufficientBalance();
        // Divide first so a valid large balance does not overflow the fee multiplication.
        uint256 fee=(value / 10000)*feeBps+((value % 10000)*feeBps)/10000;
        balanceOf[sender]-=value;
        balanceOf[recipient]+=value-fee;
        emit Transfer(sender,recipient,value-fee);
        if (fee!=0) {
            balanceOf[feeRecipient]+=fee;
            emit Transfer(sender,feeRecipient,fee);
        }
    }
}

contract ControlsTokenV2 is ControlsTokenV1 {
    bytes32 public v2Marker;
    error InvalidInitialization();
    event V2Initialized(bytes32 marker);
    function version() external pure override returns (uint256) { return 2; }
    function initializeV2(bytes32 marker) external onlyAuthority {
        if (marker==bytes32(0) || v2Marker!=bytes32(0)) revert InvalidInitialization();
        v2Marker=marker;
        emit V2Initialized(marker);
    }
}
